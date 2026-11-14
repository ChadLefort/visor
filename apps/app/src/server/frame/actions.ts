import { randomUUID } from 'node:crypto';

import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { needDismissal, type NeedDismissalInput } from '@visor/shared/needs-you-dismissals';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import type { Ticket } from '@visor/shared/types';

import type { Answers, NeedSource, TodayNeed } from './today';

const SNOOZE_MS = 60 * 60_000;

/** The real operations behind a frame's actions, each the same one the app uses. */
export type FrameOperations = {
  approve: (key: string) => Promise<void>;
  reply: (key: string, content: string, requestId: string) => Promise<void>;
  snooze: (key: string, until: string) => Promise<void>;
  dismiss: (dismissal: NeedDismissalInput) => Promise<void>;
  completeTodo: (id: string, revision: number) => Promise<void>;
  reopenTodo: (id: string, revision: number) => Promise<void>;
};

type ActionContext = {
  operations: FrameOperations;
  dashboard: () => Promise<Dashboard>;
  /** Needs you as the frame shows it, with these answers for the conversations asking. */
  needs: (dashboard: Dashboard, answers: Answers) => TodayNeed[];
  /** The answers a conversation offers now, read fresh from its messages. */
  answers: (ticket: Ticket) => Promise<string[]>;
  now: () => number;
  timeZone: () => string;
};

const stale = () =>
  new WorkflowControlError('stale', 'This changed on Visor. The frame shows the latest.');

const notFound = (what: string) => new RequestError('not-found', `${what} isn't on Visor.`);

const setTodo = async (context: ActionContext, dashboard: Dashboard, id: string, done: boolean) => {
  const todo = dashboard.todos?.find((item) => item.id === id);

  if (!todo) throw notFound('That to-do');

  if (Boolean(todo.completedAt) === done) return;

  await (done ? context.operations.completeTodo : context.operations.reopenTodo)(id, todo.revision);
};

// The frame sends the answer's place. The need's id names the answers as they were read just now,
// so an answer the agent no longer offers has already failed as stale.
const reply = async (context: ActionContext, source: NeedSource, action: string) => {
  const index = Number(action.slice('reply:'.length));
  const offered = source.kind === 'agent' ? source.answers[index] : undefined;

  if (source.kind !== 'agent' || !offered) throw stale();

  await context.operations.reply(source.ticket.key, offered, randomUUID());
};

const runAction = async (
  context: ActionContext,
  dashboard: Dashboard,
  source: NeedSource,
  action: string,
) => {
  const { operations } = context;

  if (action.startsWith('reply:')) return reply(context, source, action);

  if (source.kind === 'agent') {
    if (action === 'approve') return operations.approve(source.ticket.key);

    if (action === 'snooze')
      return operations.snooze(
        source.ticket.key,
        new Date(context.now() + SNOOZE_MS).toISOString(),
      );
  }

  if (source.kind === 'item') {
    const { item } = source;

    if (action === 'done' && item.target.kind === 'todo')
      return setTodo(context, dashboard, item.target.id, true);

    if (action === 'dismiss')
      return operations.dismiss(
        needDismissal(item, 'dismiss', { now: context.now(), timeZone: context.timeZone() }),
      );
  }

  throw stale();
};

// The conversation an agent need is about, when it asked a question, so only its messages are
// read; a to-do, event or approval reads none.
const askingConversation = (dashboard: Dashboard, id: string) => {
  const key = id.startsWith('agent:') ? id.slice('agent:'.length, id.lastIndexOf(':')) : undefined;

  return conversationsOf(dashboard).find((ticket) => ticket.key === key && ticket.question);
};

/**
 * What a frame may do: check a to-do off or back on, and take one of the actions a need offered.
 * Each reads Visor fresh first, so a need that changed since the frame drew it answers 409.
 */
export const createFrameActions = (context: ActionContext) => ({
  todo: async (id: string, done: boolean) => setTodo(context, await context.dashboard(), id, done),
  need: async (id: string, action: string) => {
    const dashboard = await context.dashboard();
    const asking = askingConversation(dashboard, id);
    const offered = asking ? await context.answers(asking) : [];

    const found = context
      .needs(dashboard, (ticket) => (ticket.key === asking?.key ? offered : []))
      .find((entry) => entry.need.id === id);

    if (!found) throw stale();

    if (!found.need.actions.some((offered) => offered.id === action))
      throw new WorkflowControlError('invalid-request', 'This need does not offer that action.');

    await runAction(context, dashboard, found.source, action);
  },
});

export type FrameActions = ReturnType<typeof createFrameActions>;
