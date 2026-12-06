import { basename } from 'node:path';

import { REX_STATUSES } from '@visor/shared/rex/rex';
import type { RexStatus } from '@visor/shared/rex/rex';
import * as z from 'zod/mini';

import type { RexStatusListener } from './bridge';
import { callTerminal } from './control';
import type { RexControl } from './control';
import { TERMINAL } from './protocol';

const StatusSchema = z.object({
  records: z.optional(
    z.nullable(
      z.array(
        z.object({
          id: z.optional(z.string()),
          state: z.string(),
          kind: z.optional(z.string()),
          msg: z.optional(z.string()),
        }),
      ),
    ),
  ),
});

const WAITS = ['permission', 'question', 'auth'] as const;

export type RexWait = (typeof WAITS)[number];

export type ProgramStatus = { status: RexStatus; kind?: RexWait; msg?: string };

const known = (state: string) => REX_STATUSES.find((status) => status === state) ?? 'idle';

// A background task, like a dev server, can work forever, so only a blocked one counts.
export const programStatusOf = (control: RexControl, session: string, block: string) =>
  callTerminal(control, TERMINAL.programStatus, { session, block }, {}, StatusSchema).then(
    ({ records }): ProgramStatus => {
      const blocked = records?.find(({ state }) => state === 'blocked');
      const shown = blocked ?? records?.find(({ id }) => !id);
      const kind = WAITS.find((wait) => wait === shown?.kind);
      const msg = shown?.msg?.trim();

      return {
        status: shown ? known(shown.state) : 'idle',
        ...(kind ? { kind } : {}),
        ...(msg ? { msg } : {}),
      };
    },
    (): ProgramStatus => ({ status: 'idle' }),
  );

const statusOf = (control: RexControl, session: string, block: string) =>
  programStatusOf(control, session, block).then(({ status }) => status);

type Foreground = { script?: string; argv0?: string; name?: string } | null | undefined;

// Prefer script over argv0/name so node-run CLIs read as themselves; strip leading '-' from login shells.
export const programName = (foreground: Foreground) =>
  basename(foreground?.script ?? foreground?.argv0 ?? foreground?.name ?? '').replace(/^-/, '');

const ProcessChangedSchema = z.object({
  foreground: z.optional(
    z.nullable(
      z.object({
        script: z.optional(z.string()),
        argv0: z.optional(z.string()),
        name: z.optional(z.string()),
      }),
    ),
  ),
});

const EventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('session_event'),
    payload: z.object({
      session_id: z.string(),
      event: z.discriminatedUnion('type', [
        z.object({
          type: z.literal('block_event'),
          payload: z.object({
            block_id: z.string(),
            name: z.string(),
            payload: z.optional(z.unknown()),
          }),
        }),
        z.object({ type: z.literal('block_closed'), payload: z.object({ block_id: z.string() }) }),
        z.object({
          type: z.literal('session_view_changed'),
          payload: z.object({ revision: z.number() }),
        }),
      ]),
    }),
  }),
  z.object({
    type: z.literal('session_created'),
    payload: z.object({ session: z.object({ session_id: z.string() }) }),
  }),
  z.object({ type: z.literal('session_destroyed'), payload: z.object({ session_id: z.string() }) }),
  z.object({ type: z.literal('session_moved'), payload: z.object({ session_id: z.string() }) }),
]);

type SessionEvent = Extract<z.infer<typeof EventSchema>, { type: 'session_event' }>['payload'];

const STATUS_EVENTS = new Set(['program_status_changed', 'program_status_removed']);

const MAX_BLOCKS = 1024;

const keep = <T>(kept: Map<string, T>, key: string, value: T) => {
  kept.delete(key);
  kept.set(key, value);

  if (kept.size > MAX_BLOCKS) kept.delete(kept.keys().next().value ?? key);
};

const changes = <T>(
  read: (session: string, block: string) => Promise<T>,
  changed: (block: string, value: T, session: string) => void,
) => {
  const sent = new Map<string, T>();
  const reading = new Map<string, { again: boolean }>();

  return async (session: string, block: string) => {
    const running = reading.get(block);

    if (running) {
      running.again = true;

      return;
    }

    if (reading.size >= MAX_BLOCKS) return;

    const turn = { again: true };

    reading.set(block, turn);

    while (turn.again) {
      turn.again = false;

      const value = await read(session, block);

      if (sent.get(block) !== value) {
        keep(sent, block, value);
        changed(block, value, session);
      }
    }

    reading.delete(block);
  };
};

// oxlint-disable-next-line visor/comments
// Rex sends process_changed each time a client starts reading a pane, even when nothing changed, and
// session_view_changed out of revision order, so only a new program or a newer revision counts.
const sessionChanges = (changed: (session: string) => void) => {
  const programs = new Map<string, string>();
  const revisions = new Map<string, number>();

  return {
    changed,
    destroyed: (session: string) => {
      revisions.delete(session);
      changed(session);
    },
    event: ({ session_id: session, event }: SessionEvent) => {
      if (event.type === 'block_closed') return void programs.delete(event.payload.block_id);

      if (event.type === 'session_view_changed') {
        if (event.payload.revision <= (revisions.get(session) ?? -1)) return;

        keep(revisions, session, event.payload.revision);

        return changed(session);
      }

      if (event.payload.name !== 'process_changed') return;

      const { block_id: block, payload } = event.payload;
      const program = programName(ProcessChangedSchema.safeParse(payload).data?.foreground);

      if (programs.get(block) === program) return;

      keep(programs, block, program);
      changed(session);
    },
  };
};

export const followStatuses = async (
  control: RexControl,
  listener: Pick<RexStatusListener, 'status' | 'sessions'>,
  ended: () => void,
) => {
  // Rex's event holds one record of several, so the pane is read again.
  const status = changes((session, block) => statusOf(control, session, block), listener.status);
  const listed = listener.sessions && sessionChanges(listener.sessions);

  control.listen({
    event: (message) => {
      const event = EventSchema.safeParse(message);

      if (!event.success) return;

      if (event.data.type === 'session_created') {
        return listed?.changed(event.data.payload.session.session_id);
      }

      if (event.data.type === 'session_moved') {
        return listed?.changed(event.data.payload.session_id);
      }

      if (event.data.type === 'session_destroyed') {
        return listed?.destroyed(event.data.payload.session_id);
      }

      listed?.event(event.data.payload);

      const { session_id: session, event: change } = event.data.payload;

      // oxlint-disable-next-line visor/comments
      // Rex closes a pane, and a killed session's panes, with no program_status_removed, and a closed pane reads as idle.
      if (change.type === 'block_closed') return void status(session, change.payload.block_id);

      if (change.type === 'block_event' && STATUS_EVENTS.has(change.payload.name)) {
        void status(session, change.payload.block_id);
      }
    },
    closed: ended,
  });

  await control.call('session.attach_all', { event_scope: 'all' }, z.unknown());
};
