import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { TaskRuntime } from '@earendil-works/pi-durable';
import type { CreateTicket } from '@visor/shared/chats/ticket';
import { JIRA_KEY, jiraInProgressJql } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';
import { lenient, LooseFlagSchema, LooseTextSchema, parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { abortTask } from '~/server/runtime/harness';

import { rememberJiraSource } from './source-links';
import { NoTicketProject } from './ticket-projects';

type JiraWatch = {
  baseline: boolean;
  seen: string[];
  query?: string;
  lastPoll?: string;
  error?: string;
  waiting?: string;
  waitingKeys?: string[];
  candidates?: { key: string; summary: string }[];
  task?: string;
};

export const JiraDoc = defineDoc<JiraWatch>({
  kind: 'sdlc.jira-watch',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ baseline: false, seen: [] }),
});

export const JIRA_PAGE_LIMIT = 100;

const IssueTypeSchema = lenient({
  subtask: LooseFlagSchema,
  hierarchyLevel: z.catch(z.optional(z.number()), undefined),
  name: LooseTextSchema,
});

// A sub-task is a slice of its parent's work and an epic, or anything above it, holds other work.
// Jira Server leaves out the hierarchy level, so there only the epic type's name says so.
const isPartOrContainer = (issuetype: unknown) => {
  const { subtask, hierarchyLevel, name } = IssueTypeSchema.parse(issuetype);

  if (subtask) return true;

  return hierarchyLevel === undefined ? name === 'Epic' : hierarchyLevel > 0;
};

const IssueSchema = z.looseObject({
  key: z.string().check(z.regex(JIRA_KEY)),
  fields: z.object({
    summary: z.string(),
    description: z.optional(z.unknown()),
    issuetype: z.optional(z.unknown()),
  }),
});

const heldBack = new WeakSet<CreateTicket>();

const startsOnItsOwn = (ticket: CreateTicket) => !heldBack.has(ticket);

export const parseJiraIssueRecord = (value: unknown, server?: string): CreateTicket => {
  const issue = parseOrThrow(
    IssueSchema,
    value,
    () => new Error('Jira returned an invalid issue; cursor was not advanced.'),
  );

  const ticket: CreateTicket = {
    key: issue.key,
    summary: issue.fields.summary,
    description:
      typeof issue.fields.description === 'string'
        ? issue.fields.description
        : JSON.stringify(issue.fields.description ?? 'No description supplied.'),
  };

  rememberJiraSource(ticket, issue, server);

  if (isPartOrContainer(issue.fields.issuetype)) heldBack.add(ticket);

  return ticket;
};

export const JIRA_READ_FAILED = 'Jira read failed. Check your API token in Settings, Jira.';

export const JIRA_NOT_CONNECTED = 'Connect Jira in Settings to use it here.';

type JiraReadFailureKind = 'token' | 'slow' | 'rest';

export class JiraReadFailure extends Error {
  constructor(
    readonly kind: JiraReadFailureKind,
    options?: ErrorOptions,
  ) {
    super(`Jira read failed: ${kind}.`, options);
    this.name = 'JiraReadFailure';
  }
}

const READ_FAILED: Record<JiraReadFailureKind, string> = {
  token: 'Connect Jira in Settings to read your assigned tickets.',
  slow: "Jira didn't answer in time.",
  rest: JIRA_READ_FAILED,
};

export const jiraReadMessage = (error: unknown) =>
  READ_FAILED[error instanceof JiraReadFailure ? error.kind : 'rest'];

export type JiraReader = (signal: AbortSignal, board: JiraBoard) => Promise<CreateTicket[]>;

export type JiraTicketReader = (
  key: string,
  board: JiraBoard,
  signal: AbortSignal,
) => Promise<CreateTicket | undefined>;

type WatchState = { phase: 'poll'; at: number };

type WatchRuntime = TaskRuntime<Record<string, never>, WatchState, string, object>;

const startNew = async (
  issues: CreateTicket[],
  seen: readonly string[],
  intake: (input: CreateTicket) => Promise<unknown>,
) => {
  const waiting: { key: string; message: string }[] = [];

  for (const issue of issues) {
    if (seen.includes(issue.key) || !startsOnItsOwn(issue)) continue;

    try {
      await intake(issue);
    } catch (error) {
      if (!(error instanceof NoTicketProject)) throw error;

      waiting.push({ key: issue.key, message: error.message });
    }
  }

  return waiting;
};

const inOrder = (board: JiraBoard): JiraBoard => ({
  ...board,
  projectKeys: board.projectKeys.toSorted(),
  columns: [
    {
      name: '',
      statuses: board.columns
        .flatMap(({ statuses }) => statuses)
        .toSorted((a, b) => a.id.localeCompare(b.id)),
    },
  ],
});

const seenBefore = (issues: CreateTicket[], query: string, previous: JiraWatch | undefined) => {
  if (!previous?.baseline) return issues.map(({ key }) => key);

  if ((previous.query ?? query) === query) return previous.seen;

  return issues.map(({ key }) => key).filter((key) => !previous.waitingKeys?.includes(key));
};

const pollJira = async (
  runtime: WatchRuntime,
  context: Context,
  intervalMs: number,
  intake: (input: CreateTicket) => Promise<unknown>,
  read: JiraReader,
  readBoard: () => Promise<JiraBoard>,
  login: () => unknown,
) => {
  const asked = login();
  const board = await readBoard();
  const issues = await read(runtime.signal, board);

  if (login() !== asked) return pollAgain(runtime, context, intervalMs);

  if (issues.length >= JIRA_PAGE_LIMIT) {
    throw new RequestError(
      'unavailable',
      'Jira result reached the page limit; narrow the query before enabling intake.',
    );
  }

  const previous = await runtime.snapshot(JiraDoc, runtime.conversationId, context);
  const query = jiraInProgressJql(inOrder(board)) ?? '';
  const seen = seenBefore(issues, query, previous);
  const waiting = await startNew(issues, seen, intake);
  const waitingKeys = waiting.map(({ key }) => key);

  await runtime.commit(async (tx) => {
    if (login() !== asked) return nextPoll(runtime, intervalMs);

    const watch = await tx.doc(JiraDoc, runtime.conversationId);
    const [first] = waiting;

    delete watch.error;

    if (first) watch.waiting = first.message;
    else delete watch.waiting;

    Object.assign(watch, {
      baseline: true,
      query,
      seen: issues.map(({ key }) => key).filter((key) => !waitingKeys.includes(key)),
      waitingKeys,
      candidates: issues.map(({ key, summary }) => ({ key, summary })),
      lastPoll: new Date().toISOString(),
    });

    return nextPoll(runtime, intervalMs);
  }, context);
};

const nextPoll = (runtime: WatchRuntime, intervalMs: number) => {
  const at = runtime.now() + intervalMs;

  return { status: 'sleeping' as const, until: at, checkpoint: { phase: 'poll' as const, at } };
};

const pollAgain = (runtime: WatchRuntime, context: Context, intervalMs: number) =>
  runtime.commit(async () => nextPoll(runtime, intervalMs), context);

// oxlint-disable-next-line visor/comments -- what a Jira error can hold
// Messages written for the owner, like a missing repository setting, are shown as they are, and a
// failed read says what it can. Anything else may carry request details, so it stays generic.
const pollFailure = (error: unknown) => {
  if (error instanceof RequestError) return error.message;

  if (error instanceof JiraReadFailure) return jiraReadMessage(error);

  return 'Jira polling failed. Visor tries again at the next check.';
};

const recordPollFailure = async (
  runtime: WatchRuntime,
  context: Context,
  intervalMs: number,
  error: unknown,
) => {
  if (runtime.signal.aborted) throw new Error('Jira watcher interrupted.');

  await runtime.commit(async (tx) => {
    const watch = await tx.doc(JiraDoc, runtime.conversationId);

    watch.error = pollFailure(error);
    watch.lastPoll = new Date().toISOString();

    return nextPoll(runtime, intervalMs);
  }, context);
};

export const createJiraWatcher = (
  intervalMs: number,
  intake: (input: CreateTicket) => Promise<unknown>,
  read: JiraReader,
  readBoard: () => Promise<JiraBoard>,
  login: () => unknown,
) =>
  defineTask<Record<string, never>, WatchState, string>({
    name: 'sdlc.jira-watch',
    version: 1,
    initial: () => ({ phase: 'poll', at: Date.now() }),
    phases: {
      poll: async (_task, runtime, context) => {
        const asked = login();

        try {
          await pollJira(runtime, context, intervalMs, intake, read, readBoard, login);
        } catch (error) {
          if (login() !== asked) await pollAgain(runtime, context, intervalMs);
          else await recordPollFailure(runtime, context, intervalMs, error);
        }
      },
    },
    abort: abortTask,
  });
