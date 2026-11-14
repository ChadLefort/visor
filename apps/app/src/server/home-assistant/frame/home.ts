import {
  FRAME_LIMITS,
  type FrameCallResult,
  type FrameEntity,
  type FrameEntityCatalog,
  type FrameHome,
  type FrameHomeCall,
} from '@visor/shared/frame';
import { type FrameSensorDays, type FrameSensorHistory } from '@visor/shared/frame-devices';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { RequestError } from '@visor/shared/responses';

import type { HomeAssistantClient } from '../client';
import type { HomeAssistantLive, LiveChange } from '../live';
import { decodePng } from '../png';
import { areaIcon, mdiIcon } from './area-icons';
import { checkCall, createConfirmations, homeServiceCall } from './call';
import { kindOf, needsConfirm, optionKindOf } from './domains';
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
import { type DrawnMap, type MapAttributes, vacuumMap } from './vacuum-map';
import { readVacuumUpkeep } from './vacuum-upkeep';
import { createWatch } from './watch';

export type FrameHomeOptions = {
  live: HomeAssistantLive;
  client: Pick<HomeAssistantClient, 'callService' | 'image' | 'mediaArt'>;
  /** The entity ids pinned for the frame, in order, read again on every snapshot. */
  pinned: () => string[];
  /** The owner's icons for area chips, by area id, over Home Assistant's own. */
  areaIcons?: () => Readonly<Record<string, FrameIconName>>;
  /** The cameras the camera cards name, whose areas the chips need too. */
  cameras?: () => string[];
  confirmMs?: number;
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

  // The rooms of the entity cards and of the camera cards, so every card can find its chip.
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

    // Its state now, so the owner's picker can tell a light that's on from one that's off.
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

/**
 * Tells listeners at once when the pinned entities' snapshot changed; the frame's stream batches
 * bursts itself. Changes to every other entity are dropped before anything is computed, and an
 * unchanged snapshot is never announced.
 */
const createHomeWatch = (options: FrameHomeOptions) => {
  const changed = ({ entities, registries }: LiveChange) => {
    const pinned = pinnedIds(options.pinned);

    // A vacuum's card also reads its device's battery, routines and choices, a lock's its door
    // and battery, and a switch, scene or person the entities in `relatedIds`.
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
  if (!pinnedIds(options.pinned).includes(call.entity))
    throw new RequestError('not-found', "That isn't pinned to the frame.");

  const entity = options.live.entities().get(call.entity);

  if (!entity) throw new RequestError('unavailable', "Home Assistant hasn't reported it yet.");

  // A speaker joins only speakers the frame shows too.
  if (call.data?.members?.some((member) => !pinnedIds(options.pinned).includes(member)))
    throw new RequestError('not-found', "Those speakers aren't all pinned to the frame.");

  checkCall(call, entity.attributes);

  const vacuum = kindOf(call.entity) === 'vacuum';

  const service =
    vacuum && call.service === 'clean_zone'
      ? vacuumZoneCall(call, await drawn(call.entity))
      : vacuum
        ? vacuumServiceCall(call, options.live)
        : { ...homeServiceCall(call, entity.attributes), entity: call.entity };

  if (needsConfirm(call.entity, call.service, entity.attributes)) {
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
  if (kindOf(entityId) !== kind || !pinnedIds(options.pinned).includes(entityId))
    throw new RequestError('not-found', `That ${what} isn't pinned to the frame.`);
};

/** Each vacuum's map, kept by its image until Home Assistant draws a new one. */
const createVacuumMaps = (options: FrameHomeOptions) => {
  const maps = new Map<string, DrawnMap>();

  return async (vacuumId: string, signal?: AbortSignal): Promise<DrawnMap> => {
    pinnedOf(options, vacuumId, 'vacuum', 'vacuum');

    const imageId = vacuumMapImage(vacuumId, options.live);
    const image = imageId && options.live.entities().get(imageId);

    if (!imageId || !image)
      throw new RequestError('not-found', "Home Assistant doesn't draw its map.");

    const kept = maps.get(imageId);

    if (kept?.map.version === image.state) return kept;

    const drawn = vacuumMap(
      decodePng(await options.client.image(imageId, signal)),
      image.attributes as MapAttributes,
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

// A sensor's longer range holds this long, so tapping between ranges doesn't ask again.
const RANGE_MS = 5 * 60_000;

/** Each pinned sensor's 7 or 30 days, kept a few minutes, one read at a time for each. */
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
  if (!current || current !== version)
    throw new RequestError('not-found', 'That artwork is no longer playing.');

  return options.client.mediaArt(speakerId, signal);
};

/** The Home Assistant entities pinned to the frame, kept live, and what the frame may do to them. */
export const createFrameHome = (options: FrameHomeOptions) => {
  const watch = createHomeWatch(options);
  const confirmations = createConfirmations(options.confirmMs, options.now);
  const drawn = createVacuumMaps(options);

  return {
    snapshot: () => readSnapshot(options),
    /** Keeps Home Assistant followed while subscribed; listeners hear only pinned changes. */
    subscribe: watch.subscribe,
    call: (call: FrameHomeCall) => runCall(options, confirmations, drawn, call),
    /** A pinned vacuum's map, drawn again only when Home Assistant's changes. */
    map: async (vacuumId: string, signal?: AbortSignal) => (await drawn(vacuumId, signal)).map,
    /** A pinned sensor's last 7 or 30 days, for its view. */
    sensorRange: createSensorRanges(options),
    /** What a pinned speaker plays next, when Home Assistant says. */
    mediaQueue: (speakerId: string) => readQueue(options, speakerId),
    /** A pinned speaker's artwork, while `version` is what it plays. */
    mediaArt: (speakerId: string, version: string, signal?: AbortSignal) =>
      readArt(options, speakerId, version, signal),
    /** A pinned vacuum's upkeep and its last week's cleans. */
    upkeep: (vacuumId: string) => {
      pinnedOf(options, vacuumId, 'vacuum', 'vacuum');

      return readVacuumUpkeep(vacuumId, options.live, (options.now ?? Date.now)());
    },
    /** Every entity the frame can show, for the owner's picker. */
    catalog: async (signal?: AbortSignal) => {
      signal?.throwIfAborted();
      await options.live.ready();

      return readCatalog(options);
    },
    close: watch.close,
  };
};

export type FrameHomeService = ReturnType<typeof createFrameHome>;
