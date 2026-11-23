import type { FrameVoice } from '@visor/shared/frame';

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

/** What Visor's voice route heard, and once it answers, what it said. */
export type VoiceExchange = { heard: string; reply?: string };

/** The busy satellite that changed last, or none when every satellite is idle. */
const activeSatellite = (live: Pick<HomeAssistantLive, 'entities'>) => {
  let active: { id: string; phase: FrameVoice['phase']; name: string; at: number } | undefined;

  for (const [id, entity] of live.entities()) {
    const phase = id.startsWith(SATELLITE) ? PHASES[entity.state] : undefined;
    const at = entity.changedAt ?? 0;

    if (phase && (!active || at >= active.at))
      active = { id, phase, name: entityName(id, entity.attributes), at };
  }

  return active;
};

/** The first voice satellite, by id, that's idle and so free to listen, for the frame to start. */
export const idleSatellite = (live: Pick<HomeAssistantLive, 'entities'>) => {
  const [id, entity] =
    [...live.entities()]
      .filter(([key, item]) => key.startsWith(SATELLITE) && item.state === 'idle')
      .sort(([a], [b]) => a.localeCompare(b))[0] ?? [];

  return id && entity ? { id, name: entityName(id, entity.attributes) } : undefined;
};

/**
 * What the home's voice satellites are doing, from Home Assistant's `assist_satellite` states, with
 * the words Visor's voice route last heard and spoke. A new listen clears them.
 */
// What the frame shows: the active satellite's phase and the words of the latest exchange.
const voiceSnapshot = (
  live: HomeAssistantLive,
  exchange: VoiceExchange | undefined,
  at: number,
): FrameVoice => {
  const active = activeSatellite(live);

  return {
    phase: active?.phase ?? 'idle',
    ...(active ? { satellite: active.name } : {}),
    ...(exchange ? { heard: exchange.heard.slice(0, HEARD_LIMIT) } : {}),
    ...(exchange?.reply ? { reply: exchange.reply.slice(0, REPLY_LIMIT) } : {}),
    at: new Date(at).toISOString(),
  };
};

export const createFrameVoice = ({
  live,
  now = Date.now,
}: {
  live: HomeAssistantLive;
  now?: () => number;
}) => {
  const states = new Map<string, string>();
  let exchange: VoiceExchange | undefined;
  let at = now();

  const snapshot = () => voiceSnapshot(live, exchange, at);

  // When the phase or words last changed is part of what's sent, so it isn't compared.
  const announce = () => {
    if (!watch.moved()) return;

    at = now();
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

  return {
    snapshot,
    subscribe: watch.subscribe,
    /** Every voice satellite's name, for Settings, Frame. */
    satellites: () =>
      [...live.entities()].flatMap(([id, entity]) =>
        id.startsWith(SATELLITE) ? [entityName(id, entity.attributes)] : [],
      ),
    /** Visor's voice route calls this when a request arrives and again once it's answered. */
    exchange: (next: VoiceExchange) => {
      exchange = next;
      announce();
    },
    close: watch.close,
  };
};
