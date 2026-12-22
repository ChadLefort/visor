import type { FrameVoice } from '@visor/frame-shared/wire/frame';
import * as z from 'zod/mini';

import type { HomeAssistantLive, LiveChange } from '../live';
import { entityName } from './entity';
import { createWatch } from './watch';

const SATELLITE = 'assist_satellite.';

const PHASES: Partial<Record<string, FrameVoice['phase']>> = {
  listening: 'listening',
  processing: 'thinking',
  responding: 'speaking',
};

const HEARD_LIMIT = 1000;
const REPLY_LIMIT = 2000;

export type VoiceExchange = { heard?: string; reply?: string };

const AnnounceSchema = z.object({
  data: z.object({
    domain: z.literal('assist_satellite'),
    service: z.literal('announce'),
    service_data: z.catch(z.object({ message: z.optional(z.string()) }), {}),
  }),
});

const followAnnouncements = (
  live: Pick<HomeAssistantLive, 'attach'>,
  announced: (message: string | undefined) => void,
) =>
  live.attach((socket) =>
    socket.subscribe({ type: 'subscribe_events', event_type: 'call_service' }, (event) => {
      const call = z.safeParse(AnnounceSchema, event);

      if (call.success) announced(call.data.data.service_data.message);
    }),
  );

const activeSatellite = (live: Pick<HomeAssistantLive, 'entities'>) => {
  let active: { id: string; phase: FrameVoice['phase']; name: string; at: number } | undefined;

  for (const [id, entity] of live.entities()) {
    const phase = id.startsWith(SATELLITE) ? PHASES[entity.state] : undefined;
    const at = entity.changedAt ?? 0;

    if (phase && (!active || at >= active.at)) {
      active = { id, phase, name: entityName(id, entity.attributes), at };
    }
  }

  return active;
};

export const idleSatellite = (live: Pick<HomeAssistantLive, 'entities'>) => {
  const [id, entity] =
    [...live.entities()]
      .filter(([key, item]) => key.startsWith(SATELLITE) && item.state === 'idle')
      .sort(([a], [b]) => a.localeCompare(b))[0] ?? [];

  return id && entity ? { id, name: entityName(id, entity.attributes) } : undefined;
};

const voiceSnapshot = (
  live: HomeAssistantLive,
  exchange: VoiceExchange | undefined,
  at: number,
): FrameVoice => {
  const active = activeSatellite(live);

  return {
    phase: active?.phase ?? 'idle',
    ...(active ? { satellite: active.name } : {}),
    ...(exchange?.heard ? { heard: exchange.heard.slice(0, HEARD_LIMIT) } : {}),
    ...(exchange?.reply ? { reply: exchange.reply.slice(0, REPLY_LIMIT) } : {}),
    at: new Date(at).toISOString(),
  };
};

export const createFrameVoice = ({ live }: { live: HomeAssistantLive }) => {
  const states = new Map<string, string>();
  let exchange: VoiceExchange | undefined;
  let at = Date.now();

  const snapshot = () => voiceSnapshot(live, exchange, at);

  // When the phase or words last changed is part of what's sent, so it isn't compared.
  const announce = () => {
    if (!watch.moved()) return;

    at = Date.now();
    watch.notify();
  };

  const changed = (change: LiveChange) => {
    const satellites = [...change.entities].filter((id) => id.startsWith(SATELLITE));

    for (const id of satellites) {
      const state = live.entities().get(id)?.state ?? 'idle';

      if (state === 'listening' && states.get(id) !== 'listening') exchange = undefined;

      states.set(id, state);
    }

    if (satellites.length || change.entities.size === 0) announce();
  };

  const watch = createWatch({ live, changed, read: () => ({ ...snapshot(), at: undefined }) });

  const detach = followAnnouncements(live, (message) => {
    exchange = message ? { reply: message } : undefined;
    announce();
  });

  return {
    snapshot,
    subscribe: watch.subscribe,
    satellites: () =>
      [...live.entities()].flatMap(([id, entity]) =>
        id.startsWith(SATELLITE) ? [entityName(id, entity.attributes)] : [],
      ),
    exchange: (next: VoiceExchange) => {
      exchange = next;
      announce();
    },
    close: () => {
      detach();
      watch.close();
    },
  };
};
