import type { Context } from '@earendil-works/chord/context';
import {
  type ConversationId,
  defineDoc,
  defineTask,
  type TaskRuntime,
  type Tx,
} from '@earendil-works/pi-durable';
import { JIRA_KEY, type JiraBoard, jiraInProgressJql } from '@visor/shared/jira-panel';
import { record } from '@visor/shared/json-shape';
import { WorkflowControlError } from '@visor/shared/responses';
import type { CreateTicket } from '@visor/shared/types';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { capture } from '@/server/processes/capture';
import { abortTask } from '@/server/runtime/harness';
import { BoardDoc } from '@/server/workflow/documents';

import { rememberJiraSource } from './source-links';

type JiraWatch = {
  baseline: boolean;
  seen: string[];
  lastPoll?: string;
  error?: string;
  candidates?: { key: string; summary: string }[];
  /** The watcher task, while Jira intake is on. */
  task?: string;
};

/** What the Jira watcher last saw, on the profile's root conversation. */
export const JiraDoc = defineDoc<JiraWatch>({
  kind: 'sdlc.jira-watch',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ baseline: false, seen: [] }),
});

const isWatch = (value: unknown): value is Omit<JiraWatch, 'task'> =>
  typeof value === 'object' &&
  value !== null &&
  'baseline' in value &&
  typeof value.baseline === 'boolean' &&
  'seen' in value &&
  Array.isArray(value.seen);

/** Moves the watcher's state and task out of the board, where older profiles kept them. */
export const moveJiraWatch = async (tx: Tx, root: ConversationId) => {
  const board = await tx.doc(BoardDoc, root);

  if (board.jira === undefined && board.watcher === undefined) return;

  const watch = await tx.doc(JiraDoc, root);

  if (isWatch(board.jira)) Object.assign(watch, board.jira);

  if (board.watcher !== undefined) watch.task = board.watcher;

  delete board.jira;
  delete board.watcher;
};

/** The most issues one Jira read returns; a read that fills it may have missed some. */
export const JIRA_PAGE_LIMIT = 100;

export const jiraArgs = (jql: string) => [
  'issue',
  'list',
  '--jql',
  jql,
  '--order-by',
  'updated',
  '--raw',
  '--paginate',
  `0:${JIRA_PAGE_LIMIT}`,
];

// A sub-task is a slice of its parent's work and an epic, or anything above it, holds other work.
// Jira Server leaves out the hierarchy level, so there only the epic type's name says so.
const isPartOrContainer = (issuetype: unknown) => {
  const { subtask, hierarchyLevel, name } = record(issuetype);

  if (subtask === true) return true;

  return typeof hierarchyLevel === 'number' ? hierarchyLevel > 0 : name === 'Epic';
};

const heldBack = new WeakSet<CreateTicket>();

/** Whether the Jira watcher starts this ticket by itself; sub-tasks and epics start only by hand. */
export const startsOnItsOwn = (ticket: CreateTicket) => !heldBack.has(ticket);

export const parseJiraIssues = (raw: string): CreateTicket[] => {
  const value: unknown = JSON.parse(raw);

  const issues = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && 'issues' in value
      ? value.issues
      : null;

  if (!Array.isArray(issues)) throw new Error('Unexpected Jira response; cursor was not advanced.');

  return issues.map(
    (issue: {
      key?: unknown;
      url?: unknown;
      self?: unknown;
      fields?: { summary?: unknown; description?: unknown; issuetype?: unknown };
    }) => {
      if (
        typeof issue.key !== 'string' ||
        !JIRA_KEY.test(issue.key) ||
        typeof issue.fields?.summary !== 'string'
      ) {
        throw new Error('Jira returned an invalid issue; cursor was not advanced.');
      }

      const ticket: CreateTicket = {
        key: issue.key,
        summary: issue.fields.summary,
        description:
          typeof issue.fields.description === 'string'
            ? issue.fields.description
            : JSON.stringify(issue.fields.description ?? 'No description supplied.'),
      };

      rememberJiraSource(ticket, issue);

      if (isPartOrContainer(issue.fields.issuetype)) heldBack.add(ticket);

      return ticket;
    },
  );
};

const read = async (args: string[], signal?: AbortSignal) => {
  signal?.throwIfAborted();

  try {
    const {
      ok,
      code,
      signal: stoppedBy,
      overLimit,
      stdout,
    } = await capture(['jira', ...args], {
      signal,
      timeout: 30000,
      maxBuffer: 8 * 1024 * 1024,
    });

    if (!ok) throw new Error('jira failed.', { cause: { code, signal: stoppedBy, overLimit } });

    return stdout;
  } catch (error) {
    // The CLI's stderr can hold credentials, so the cause says only how it ended.
    throw new Error('Jira read failed. Check the API token and CLI configuration.', {
      cause: error,
    });
  }
};

/** Reads the owner's tickets in the board's building lanes, the ones intake can start. */
export type JiraReader = (signal: AbortSignal) => Promise<CreateTicket[]>;

export const createInProgressReader =
  (readBoard: () => Promise<JiraBoard>): JiraReader =>
  async (signal) => {
    const jql = jiraInProgressJql(await readBoard());

    // A board without a building lane has nothing for intake to start.
    return jql ? parseJiraIssues(await read(jiraArgs(jql), signal)) : [];
  };

type WatchState = { phase: 'poll'; at: number };

type WatchRuntime = TaskRuntime<Record<string, never>, WatchState, string, object>;

const pollJira = async (
  runtime: WatchRuntime,
  context: Context,
  intervalMs: number,
  intake: (input: CreateTicket) => Promise<unknown>,
  read: JiraReader,
) => {
  const issues = await read(runtime.signal);
  const previous = await runtime.snapshot(JiraDoc, runtime.conversationId, context);

  if (issues.length >= JIRA_PAGE_LIMIT)
    throw new WorkflowControlError(
      'unavailable',
      'Jira result reached the CLI page limit; narrow the query before enabling intake.',
    );

  if (previous?.baseline) {
    const seen = new Set(previous.seen);

    for (const issue of issues) {
      if (!seen.has(issue.key) && startsOnItsOwn(issue)) await intake(issue);
    }
  }

  await runtime.commit(async (tx) => {
    const watch = await tx.doc(JiraDoc, runtime.conversationId);

    delete watch.error;
    Object.assign(watch, {
      baseline: true,
      seen: issues.map((issue) => issue.key),
      candidates: issues.map(({ key, summary }) => ({ key, summary })),
      lastPoll: new Date().toISOString(),
    });

    return nextPoll(runtime, intervalMs);
  }, context);
};

// Sleeps until the next poll, holding nothing while it waits.
const nextPoll = (runtime: WatchRuntime, intervalMs: number) => {
  const at = runtime.now() + intervalMs;

  return { status: 'sleeping' as const, until: at, checkpoint: { phase: 'poll' as const, at } };
};

// Messages written for the owner, like a missing repository setting, are shown as they are.
// Anything else may carry CLI output, so it stays generic.
const pollFailure = (error: unknown) =>
  error instanceof WorkflowControlError
    ? error.message
    : 'Jira polling failed. Check CLI authentication and JSON output locally; no cursor was advanced.';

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
) =>
  defineTask<Record<string, never>, WatchState, string>({
    name: 'sdlc.jira-watch',
    version: 1,
    initial: () => ({ phase: 'poll', at: Date.now() }),
    phases: {
      poll: async (_task, runtime, context) => {
        try {
          await pollJira(runtime, context, intervalMs, intake, read);
        } catch (error) {
          await recordPollFailure(runtime, context, intervalMs, error);
        }
      },
    },
    abort: abortTask,
  });
