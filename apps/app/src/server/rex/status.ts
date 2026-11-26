import { REX_STATUSES, type RexStatus } from '@visor/shared/rex';
import * as z from 'zod/mini';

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

/** Tells `report` each pane's status as it changes, once `control` is attached to every session. */
export const followStatuses = async (
  control: RexControl,
  report: (block: string, status: RexStatus, session: string) => void,
  ended: () => void,
) => {
  const sent = new Map<string, RexStatus>();
  const reading = new Map<string, { again: boolean }>();

  const read = async (session: string, block: string) => {
    const running = reading.get(block);

    if (running) {
      running.again = true;

      return;
    }

    const turn = { again: true };

    reading.set(block, turn);

    while (turn.again) {
      turn.again = false;

      // Rex's event holds one record of several, so the pane is read again, one read at a time.
      const status = await statusOf(control, session, block);

      if (sent.get(block) !== status) {
        sent.set(block, status);
        report(block, status, session);
      }
    }

    reading.delete(block);
  };

  control.listen({
    event: (message) => {
      const event = BlockEventSchema.safeParse(message);

      if (!event.success || !STATUS_EVENTS.has(event.data.payload.event.payload.name)) return;

      void read(event.data.payload.session_id, event.data.payload.event.payload.block_id);
    },
    closed: ended,
  });

  await control.call('session.attach_all', { event_scope: 'all' }, z.unknown());
};
