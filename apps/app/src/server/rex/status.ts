import { REX_STATUSES, type RexStatus } from '@visor/shared/rex';
import * as z from 'zod/mini';

import { callTerminal, type RexControl } from './control';
import { TERMINAL } from './protocol';

const StatusSchema = z.object({
  records: z.optional(z.nullable(z.array(z.object({ state: z.string() })))),
});

const known = (state: string) => REX_STATUSES.find((status) => status === state) ?? 'idle';

/**
 * What a pane's program reports. Claude Code sends a record for its own state and one for each
 * background task, so a task still working or waiting on the owner shows even while the agent itself
 * sits idle. A program that reports nothing, or an older Rex, reads as idle.
 */
export const statusOf = (control: RexControl, session: string, block: string) =>
  callTerminal(control, TERMINAL.programStatus, { session, block }, {}, StatusSchema).then(
    ({ records }): RexStatus => {
      const states = new Set((records ?? []).map(({ state }) => known(state)));

      return REX_STATUSES.find((status) => states.has(status)) ?? 'idle';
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

/**
 * Tells `report` each pane's status as its program changes it, once Rex has `control` attached to
 * every session. A change is read from Rex rather than taken from its event, which carries one
 * record of several. One read runs per pane at a time, and an event during it reads again, so a
 * slow answer never overwrites a newer one.
 */
export const followStatuses = async (
  control: RexControl,
  report: (block: string, status: RexStatus) => void,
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

      const status = await statusOf(control, session, block);

      if (sent.get(block) !== status) {
        sent.set(block, status);
        report(block, status);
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
