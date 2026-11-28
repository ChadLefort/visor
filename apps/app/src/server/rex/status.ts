import { REX_STATUSES, type RexStatus } from '@visor/shared/rex';
import * as z from 'zod/mini';

import type { RexStatusListener } from './bridge';
import { callTerminal, type RexControl } from './control';
import { TERMINAL } from './protocol';

const StatusSchema = z.object({
  records: z.optional(
    z.nullable(z.array(z.object({ id: z.optional(z.string()), state: z.string() }))),
  ),
});

const known = (state: string) => REX_STATUSES.find((status) => status === state) ?? 'idle';

// A background task, like a dev server, can work forever, so only a blocked one counts.
export const statusOf = (control: RexControl, session: string, block: string) =>
  callTerminal(control, TERMINAL.programStatus, { session, block }, {}, StatusSchema).then(
    ({ records }): RexStatus => {
      const read = (records ?? []).map(({ id, state }) => ({ id, state: known(state) }));

      if (read.some(({ state }) => state === 'blocked')) return 'blocked';

      return read.find(({ id }) => !id)?.state ?? 'idle';
    },
    (): RexStatus => 'idle',
  );

const BlockEventSchema = z.object({
  type: z.literal('session_event'),
  payload: z.object({
    session_id: z.string(),
    event: z.object({
      type: z.literal('block_event'),
      payload: z.object({ block_id: z.string(), name: z.string() }),
    }),
  }),
});

const STATUS_EVENTS = new Set(['program_status_changed', 'program_status_removed']);

// Reads one pane's value again for each event, one read at a time, and says when it changed.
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

    const turn = { again: true };

    reading.set(block, turn);

    while (turn.again) {
      turn.again = false;

      const value = await read(session, block);

      if (sent.get(block) !== value) {
        sent.set(block, value);
        changed(block, value, session);
      }
    }

    reading.delete(block);
  };
};

/**
 * Tells `listener` each pane's status as it changes, and that its program changed, once `control`
 * is attached to every session. Any event of a pane's may mean a new program, so each is checked.
 */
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

      const { session_id: session } = event.data.payload;
      const { block_id: block, name } = event.data.payload.event.payload;

      if (STATUS_EVENTS.has(name)) void status(session, block);

      void programs?.(session, block);
    },
    closed: ended,
  });

  await control.call('session.attach_all', { event_scope: 'all' }, z.unknown());
};
