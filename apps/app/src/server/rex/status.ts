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

const BlockEventSchema = z.object({
  type: z.literal('session_event'),
  payload: z.object({
    session_id: z.string(),
    event: z.discriminatedUnion('type', [
      z.object({
        type: z.literal('block_event'),
        payload: z.object({ block_id: z.string(), name: z.string() }),
      }),
      z.object({ type: z.literal('block_closed'), payload: z.object({ block_id: z.string() }) }),
    ]),
  }),
});

const STATUS_EVENTS = new Set(['program_status_changed', 'program_status_removed']);

const MAX_BLOCKS = 1024;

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
        sent.delete(block);
        sent.set(block, value);

        if (sent.size > MAX_BLOCKS) sent.delete(sent.keys().next().value ?? block);

        changed(block, value, session);
      }
    }

    reading.delete(block);
  };
};

export const followStatuses = async (
  control: RexControl,
  listener: Pick<RexStatusListener, 'status' | 'program'>,
  ended: () => void,
  programOf: (session: string, block: string) => Promise<string>,
) => {
  // Rex's event holds one record of several, so the pane is read again.
  const status = changes((session, block) => statusOf(control, session, block), listener.status);
  const { program } = listener;

  const programs =
    program && changes(programOf, (block, _value, session) => program(block, session));

  control.listen({
    event: (message) => {
      const event = BlockEventSchema.safeParse(message);

      if (!event.success) return;

      const { session_id: session, event: change } = event.data.payload;
      const { block_id: block } = change.payload;

      // oxlint-disable-next-line visor/comments
      // Rex closes a pane, and a killed session's panes, with no program_status_removed, and a closed pane reads as idle.
      if (change.type === 'block_closed') return void status(session, block);

      if (STATUS_EVENTS.has(change.payload.name)) void status(session, block);

      // Rex has no dedicated program-change event, so any block event re-checks the foreground program.
      void programs?.(session, block);
    },
    closed: ended,
  });

  await control.call('session.attach_all', { event_scope: 'all' }, z.unknown());
};
