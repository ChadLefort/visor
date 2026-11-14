import { defineDoc, type TaskId } from '@earendil-works/pi-durable';
import {
  defaultHeartbeat,
  type HeartbeatBeat,
  type HeartbeatInput,
  HeartbeatInputSchema,
  type HeartbeatSettings,
  type HeartbeatView,
} from '@visor/shared/heartbeat';
import { parseRequest } from '@visor/shared/responses';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { localDay } from '@/server/chats/day-chats';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

import type { Signal } from './signals';

const KEPT_BEATS = 12;

/**
 * The heartbeat's settings and what it remembers between checks: the news it has seen, news it's
 * holding until the next message may go, when it last messaged, and each day's chat.
 */
export type HeartbeatState = {
  settings?: HeartbeatSettings;
  revision: number;
  owner?: OwnerPrincipal;
  /** The background task that waits for the next check, while it's on. */
  task?: TaskId;
  nextAt?: number;
  seen: string[];
  held: Signal[];
  lastSentAt?: number;
  days: Record<string, string>;
  beats: HeartbeatBeat[];
};

export const HeartbeatDoc = defineDoc<HeartbeatState>({
  kind: 'durable.heartbeat',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ revision: 0, seen: [], held: [], days: {}, beats: [] }),
});

/** This machine's zone until the owner saves one from their browser. */
const settingsOf = (state: HeartbeatState | undefined) =>
  state?.settings ?? defaultHeartbeat(Intl.DateTimeFormat().resolvedOptions().timeZone);

// A plain copy: nested values read inside a commit stop working once it settles.
export const publicHeartbeat = (state: HeartbeatState | undefined, now: number): HeartbeatView => {
  const settings = settingsOf(state);
  const today = state?.days[localDay(now, settings.timeZone)];

  // oxlint-disable-next-line react-doctor/no-json-parse-stringify-clone -- A plain JSON copy that outlives the commit.
  return JSON.parse(
    JSON.stringify({
      settings,
      revision: state?.revision ?? 0,
      ...(state?.nextAt ? { nextAt: new Date(state.nextAt).toISOString() } : {}),
      beats: state?.beats ?? [],
      ...(today ? { today } : {}),
    }),
  );
};

export const recordBeat = (state: HeartbeatState, beat: HeartbeatBeat) => {
  state.beats = [beat, ...state.beats].slice(0, KEPT_BEATS);
};

export const parseHeartbeatInput = (input: unknown) =>
  parseRequest(
    HeartbeatInputSchema,
    input,
    'Provide the heartbeat settings: whether it’s on, a channel, its hours, how often it checks, what it watches and your notes.',
  );

/** Hours in order, every day left out, and `model: null` back to Pi's default model. */
export const heartbeatSettings = ({
  model,
  days,
  ...input
}: HeartbeatInput): HeartbeatSettings => ({
  ...input,
  ...(model ? { model } : {}),
  windows: input.windows.toSorted((a, b) => a.start.localeCompare(b.start)),
  // Every day is left out, as older settings already leave it.
  ...(days && days.length < 7 ? { days: days.toSorted((a, b) => a - b) } : {}),
  instructions: input.instructions.trim(),
});
