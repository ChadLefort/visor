import { defineDoc } from '@earendil-works/pi-durable';
import type { TaskId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import {
  defaultHeartbeat,
  HeartbeatBeatSchema,
  HeartbeatInputSchema,
  HeartbeatViewSchema,
} from '@visor/shared/crons/heartbeat';
import type {
  HeartbeatBeat,
  HeartbeatInput,
  HeartbeatSettings,
  HeartbeatView,
} from '@visor/shared/crons/heartbeat';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { keepValid, parseOrThrow, reportOnce } from '@visor/shared/wire';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { localDay } from '~/server/time/local-day';

import type { Signal } from './signals';
import { beatsSaid, heartbeatStatus } from './status';

const KEPT_BEATS = 100;

const SHOWN_BEATS = 12;

const logger = getLogger(['visor', 'heartbeat', 'documents']);

const reportLeftOut = reportOnce();

export type HeartbeatState = {
  settings?: HeartbeatSettings;
  revision: number;
  owner?: OwnerPrincipal;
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

const settingsOf = (state: HeartbeatState | undefined) =>
  state?.settings ?? defaultHeartbeat(localTimeZone());

const keptBeats = (state: HeartbeatState | undefined) =>
  keepValid(state?.beats ?? [], HeartbeatBeatSchema, ({ index, problem }) => {
    reportLeftOut([state?.beats[index]?.at, problem], () => {
      logger.warning('Heartbeat beat {index} was left out: {problem}', { index, problem });
    });
  });

export const heartbeatHistory = (state: HeartbeatState | undefined) => ({
  settings: settingsOf(state),
  saved: Boolean(state?.settings),
  ...(state?.nextAt ? { nextAt: state.nextAt } : {}),
  beats: keptBeats(state),
});

// A plain copy: nested values read inside a commit stop working once it settles.
export const publicHeartbeat = (state: HeartbeatState | undefined, now: number): HeartbeatView => {
  const settings = settingsOf(state);
  const today = state?.days[localDay(now, settings.timeZone)];
  const beats = keptBeats(state).slice(0, SHOWN_BEATS);

  const view = {
    settings,
    revision: state?.revision ?? 0,
    ...(state?.nextAt ? { nextAt: new Date(state.nextAt).toISOString() } : {}),
    beats,
    ...(today ? { today } : {}),
  };

  const at = new Date(now);

  return parseOrThrow(
    HeartbeatViewSchema,
    {
      ...view,
      beats: beatsSaid(beats, at, settings.timeZone),
      status: heartbeatStatus(view, at),
    },
    () =>
      new RequestError(
        'unavailable',
        "The heartbeat's saved settings no longer fit, so Visor can't show them.",
      ),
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

export const heartbeatSettings = ({
  model,
  days,
  ...input
}: HeartbeatInput): HeartbeatSettings => ({
  ...input,
  ...(model ? { model } : {}),
  windows: input.windows.toSorted((a, b) => a.start.localeCompare(b.start)),
  ...(days && days.length < 7 ? { days: days.toSorted((a, b) => a - b) } : {}),
  instructions: input.instructions.trim(),
});
