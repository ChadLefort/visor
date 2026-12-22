import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import { asksFirst } from '@visor/frame-shared/wire/confirm';
import type { FrameSensorDays, FrameSensorHistory } from '@visor/frame-shared/wire/devices';
import { FRAME_LIMITS } from '@visor/frame-shared/wire/frame';
import type {
  FrameCallResult,
  FrameEntity,
  FrameEntityCatalog,
  FrameHome,
  FrameHomeCall,
} from '@visor/frame-shared/wire/frame';
import { RequestError } from '@visor/shared/responses';

import { decodePng } from '~/server/images/png';

import type { HomeAssistantClient } from '../client';
import type { HomeAssistantLive, LiveChange } from '../live';
import { areaIcon, mdiIcon } from './area-icons';
import { checkCall, createConfirmations, homeServiceCall } from './call';
import { isSensitive, kindOf, optionKindOf } from './domains';
import { entityName, frameEntity, shortName } from './entity';
import { readSensorRange } from './history';
import { lockFields, lockParts } from './lock';
import { mediaQueue, sharesQueue } from './media';
import { relatedFields, relatedIds } from './related';
import {
  roomAreas,
  vacuumFields,
  vacuumMapImage,
  vacuumParts,
  vacuumServiceCall,
  vacuumZoneCall,
} from './vacuum';
import { vacuumMap } from './vacuum-map';
import type { DrawnMap } from './vacuum-map';
import { readVacuumUpkeep } from './vacuum-upkeep';
import { createWatch } from './watch';

export type FrameHomeOptions = {
  live: HomeAssistantLive;
  client: Pick<HomeAssistantClient, 'callService' | 'image' | 'mediaArt'>;
  pinned: () => string[];
  areaIcons?: () => Readonly<Record<string, FrameIconName>>;
  cameras?: () => string[];
  now?: () => number;
};

const pinnedIds = (pinned: () => string[]) => pinned().slice(0, FRAME_LIMITS.pinned);

const readSnapshot = ({ live, pinned, areaIcons, cameras }: FrameHomeOptions): FrameHome => {
  const entities = pinnedIds(pinned).flatMap((id): FrameEntity[] => {
    const entity = live.entities().get(id);

    const mapped = entity && frameEntity(id, entity, live.area(id), live.temperatureUnit());

    const short = mapped && shortName(id, mapped.name, live.registry());

    const vacuum = entity && mapped?.kind === 'vacuum' ? vacuumFields(id, entity, live) : {};
    const lock = entity && mapped?.kind === 'lock' ? lockFields(id, entity, live) : {};
    const related = entity && mapped ? relatedFields(id, entity, live) : {};

    return mapped
      ? [{ ...mapped, ...vacuum, ...lock, ...related, ...(short ? { shortName: short } : {}) }]
      : [];
  });

  const cameraAreas = (cameras?.() ?? []).flatMap((id) => live.area(id) ?? []);

  const areaIds = [
    ...new Set([...entities.flatMap(({ area }) => (area ? [area] : [])), ...cameraAreas]),
  ];

  return {
    connected: live.connected(),
    areas: areaIds.map((id) => {
      const icon = areaIcon(areaIcons?.()[id], live.areaIcon(id));

      return { id, name: live.areas().get(id) ?? id, ...(icon ? { icon } : {}) };
    }),
    entities,
  };
};

const readCatalog = ({ live }: FrameHomeOptions): FrameEntityCatalog => {
  const entities = [...live.entities()].flatMap(([id, entity]) => {
    const kind = optionKindOf(id);

    const area = live.area(id);
    const name = entityName(id, entity.attributes);
    const short = shortName(id, name, live.registry());

    const unit = entity.attributes.unit_of_measurement;

    return kind
      ? [
          {
            id,
            kind,
            name,
            ...(short ? { shortName: short } : {}),
            ...(area ? { area } : {}),
            state: entity.state.slice(0, 100),
            ...(typeof unit === 'string' && unit ? { unit: unit.slice(0, 20) } : {}),
          },
        ]
      : [];
  });

  return {
    connected: live.connected(),
    areas: [...live.areas()]
      .map(([id, name]) => {
        const icon = mdiIcon(live.areaIcon(id));

        return { id, name, ...(icon ? { icon } : {}) };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    entities: entities.sort((a, b) => a.name.localeCompare(b.name)),
  };
};

const createHomeWatch = (options: FrameHomeOptions) => {
  const changed = ({ entities, registries }: LiveChange) => {
    const pinned = pinnedIds(options.pinned);

    const watched = [
      ...pinned,
      ...pinned
        .filter((id) => kindOf(id) === 'vacuum')
        .flatMap((id) => vacuumParts(id, options.live)),
      ...pinned.filter((id) => kindOf(id) === 'lock').flatMap((id) => lockParts(id, options.live)),
      ...pinned.flatMap((id) => relatedIds(id, options.live)),
    ];

    const relevant = registries || entities.size === 0 || watched.some((id) => entities.has(id));

    if (relevant) watch.announce();
  };

  const watch = createWatch({ live: options.live, changed, read: () => readSnapshot(options) });

  return watch;
};

const runCall = async (
  options: FrameHomeOptions,
  confirmations: ReturnType<typeof createConfirmations>,
  drawn: (vacuumId: string) => Promise<DrawnMap>,
  call: FrameHomeCall,
): Promise<FrameCallResult> => {
  if (!pinnedIds(options.pinned).includes(call.entity)) {
    throw new RequestError('not-found', "That isn't pinned to the frame.");
  }

  const entity = options.live.entities().get(call.entity);

  if (!entity) throw new RequestError('unavailable', "Home Assistant hasn't reported it yet.");

  if (call.data?.members?.some((member) => !pinnedIds(options.pinned).includes(member))) {
    throw new RequestError('not-found', "Those speakers aren't all pinned to the frame.");
  }

  checkCall(call, entity.attributes);

  const vacuum = kindOf(call.entity) === 'vacuum';

  const service =
    vacuum && call.service === 'clean_zone'
      ? vacuumZoneCall(call, await drawn(call.entity))
      : vacuum
        ? vacuumServiceCall(call, options.live)
        : { ...homeServiceCall(call, entity.attributes), entity: call.entity };

  if (asksFirst(isSensitive(call.entity, entity.attributes), call.service)) {
    if (call.confirm === undefined) return confirmations.ask(call, entity);

    confirmations.spend(call);
  }

  await options.client.callService(service.domain, service.service, {
    entity_id: service.entity,
    ...service.data,
  });

  return { status: 'done' };
};

const pinnedOf = (
  options: FrameHomeOptions,
  entityId: string,
  kind: FrameEntity['kind'],
  what: string,
) => {
  if (kindOf(entityId) !== kind || !pinnedIds(options.pinned).includes(entityId)) {
    throw new RequestError('not-found', `That ${what} isn't pinned to the frame.`);
  }
};

const createVacuumMaps = (options: FrameHomeOptions) => {
  const maps = new Map<string, DrawnMap>();

  return async (vacuumId: string, signal?: AbortSignal): Promise<DrawnMap> => {
    pinnedOf(options, vacuumId, 'vacuum', 'vacuum');

    const imageId = vacuumMapImage(vacuumId, options.live);
    const image = imageId && options.live.entities().get(imageId);

    if (!imageId || !image) {
      throw new RequestError('not-found', "Home Assistant doesn't draw its map.");
    }

    const kept = maps.get(imageId);

    if (kept?.map.version === image.state) return kept;

    const drawn = vacuumMap(
      decodePng(await options.client.image(imageId, signal)),
      image.attributes,
      roomAreas(vacuumId, options.live.registry()),
      image.state.slice(0, 80),
    );

    if (!drawn) throw new RequestError('not-found', 'Its map has no rooms to draw.');

    // Roborock's integration cleans a rectangle drawn on the map; other vacuums don't say they can.
    const platform = options.live.registry().entities.get(vacuumId)?.platform;

    const zoned =
      platform === 'roborock' ? { ...drawn, map: { ...drawn.map, zones: true } } : drawn;

    maps.set(imageId, zoned);

    return zoned;
  };
};

const RANGE_MS = 5 * 60_000;

const createSensorRanges = (options: FrameHomeOptions) => {
  const kept = new Map<string, { at: number; range: Promise<FrameSensorHistory> }>();

  const now = options.now ?? Date.now;

  return (sensorId: string, days: FrameSensorDays) => {
    pinnedOf(options, sensorId, 'sensor', 'sensor');

    const key = `${sensorId}\n${days}`;
    const found = kept.get(key);

    if (found && now() - found.at < RANGE_MS) return found.range;

    for (const [other, { at }] of kept) if (now() - at >= RANGE_MS) kept.delete(other);

    const range = readSensorRange(options.live, sensorId, days, now());

    kept.set(key, { at: now(), range });
    // A failed read isn't kept, so the next tap asks again.
    range.catch(() => kept.delete(key));

    return range;
  };
};

const readQueue = async (options: FrameHomeOptions, speakerId: string) => {
  pinnedOf(options, speakerId, 'media', 'speaker');

  if (!sharesQueue(speakerId, options.live.registry())) return { items: [] };

  const response = await options.live.command({
    type: 'call_service',
    domain: 'music_assistant',
    service: 'get_queue',
    target: { entity_id: speakerId },
    return_response: true,
  });

  return mediaQueue(speakerId, response);
};

const readArt = async (
  options: FrameHomeOptions,
  speakerId: string,
  version: string,
  signal?: AbortSignal,
) => {
  pinnedOf(options, speakerId, 'media', 'speaker');

  const entity = options.live.entities().get(speakerId);

  const current = entity && frameEntity(speakerId, entity, undefined, undefined)?.mediaArt;

  // Only the artwork it shows now, so an old version's URL can't keep fetching.
  if (!current || current !== version) {
    throw new RequestError('not-found', 'That artwork is no longer playing.');
  }

  return options.client.mediaArt(speakerId, signal);
};

export const createFrameHome = (options: FrameHomeOptions) => {
  const watch = createHomeWatch(options);
  const confirmations = createConfirmations(options.now);
  const drawn = createVacuumMaps(options);

  return {
    snapshot: () => readSnapshot(options),
    subscribe: watch.subscribe,
    call: (call: FrameHomeCall) => runCall(options, confirmations, drawn, call),
    map: async (vacuumId: string, signal?: AbortSignal) => (await drawn(vacuumId, signal)).map,
    sensorRange: createSensorRanges(options),
    mediaQueue: (speakerId: string) => readQueue(options, speakerId),
    mediaArt: (speakerId: string, version: string, signal?: AbortSignal) =>
      readArt(options, speakerId, version, signal),
    upkeep: (vacuumId: string) => {
      pinnedOf(options, vacuumId, 'vacuum', 'vacuum');

      return readVacuumUpkeep(vacuumId, options.live, (options.now ?? Date.now)());
    },
    catalog: async (signal?: AbortSignal) => {
      signal?.throwIfAborted();
      await options.live.ready();

      return readCatalog(options);
    },
    close: watch.close,
  };
};
