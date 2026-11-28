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

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { capture } from '~/server/processes/capture';
import { abortTask } from '~/server/runtime/harness';
import { BoardDoc } from '~/server/workflow/documents';

import { rememberJiraSource } from './source-links';
import { NoTicketProject } from './ticket-projects';

type JiraWatch = {
  baseline: boolean;
  seen: string[];
  lastPoll?: string;
  error?: string;
  /** Why a ticket the last poll saw waits to start, though the poll read Jira. */
  waiting?: string;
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
const startsOnItsOwn = (ticket: CreateTicket) => !heldBack.has(ticket);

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

/**
 * How a Jira CLI read failed, told apart only by how the command ended. jira exits 1 for a refused
 * token, no network and a bad query alike, and what it prints can hold credentials.
 */
export type JiraReadFailureKind = 'missing' | 'slow' | 'other';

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
  missing: "Visor can't find the Jira CLI, jira. Install it and run `jira init`.",
  slow: "Jira didn't answer in time.",
  other:
    "The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira.",
};

/** What to tell the owner about a failed read; anything but a `JiraReadFailure` reads as `other`. */
export const jiraReadMessage = (error: unknown) =>
  READ_FAILED[error instanceof JiraReadFailure ? error.kind : 'other'];

// jira-cli, from 1.0 to at least 1.7, answers a query that matches nothing with a newline, this one
// red-crossed line on stderr and exit 1, never an empty list. Only that exact line counts, and it's
// only tested, never kept.
const NO_RESULT = /^✗ No result found for given query in project "[^"\n]*"$/;

const foundNothing = ({ code, stdout, stderr }: { code: number; stdout: string; stderr: string }) =>
  code === 1 && stdout.trim() === '' && NO_RESULT.test(Bun.stripANSI(stderr).trim());

const readIssues = async (jira: string, jql: string, signal: AbortSignal) => {
  signal.throwIfAborted();

  let ended: Awaited<ReturnType<typeof capture>>;

  try {
    ended = await capture([jira, ...jiraArgs(jql)], {
      signal,
      timeout: 30000,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    // Bun can't start a command it can't find, and says so with ENOENT.
    throw new JiraReadFailure(record(error).code === 'ENOENT' ? 'missing' : 'other', {
      cause: error,
    });
  }

  signal.throwIfAborted();

  const { ok, code, signal: stoppedBy, overLimit, stdout } = ended;

  if (ok) return parseJiraIssues(stdout);

  if (!stoppedBy && foundNothing(ended)) return [];

  // The CLI's stderr can hold credentials, so the cause says only how it ended. Visor stops it only
  // when it runs too long or prints too much.
  throw new JiraReadFailure(stoppedBy && !overLimit ? 'slow' : 'other', {
    cause: { code, signal: stoppedBy, overLimit },
  });
};

/** Reads the owner's tickets in the board's building lanes, the ones intake can start. */
export type JiraReader = (signal: AbortSignal) => Promise<CreateTicket[]>;

export const createInProgressReader =
  (readBoard: () => Promise<JiraBoard>, jira = 'jira'): JiraReader =>
  async (signal) => {
    const jql = jiraInProgressJql(await readBoard());

    // A board without a building lane has nothing for intake to start.
    return jql ? readIssues(jira, jql, signal) : [];
  };

type WatchState = { phase: 'poll'; at: number };

type WatchRuntime = TaskRuntime<Record<string, never>, WatchState, string, object>;

/**
 * Starts the issues new since the last poll. One whose Jira project links no project yet waits,
 * unseen, to start once one is linked, and the issues after it start anyway.
 */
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

  const waiting = previous?.baseline ? await startNew(issues, previous.seen, intake) : [];

  await runtime.commit(async (tx) => {
    const watch = await tx.doc(JiraDoc, runtime.conversationId);
    const [first] = waiting;

    delete watch.error;

    if (first) watch.waiting = first.message;
    else delete watch.waiting;

    Object.assign(watch, {
      baseline: true,
      seen: issues
        .map((issue) => issue.key)
        .filter((key) => !waiting.some((wait) => wait.key === key)),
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

// Messages written for the owner, like a missing repository setting, are shown as they are, and a
// failed read says what it can. Anything else may carry CLI output, so it stays generic.
const pollFailure = (error: unknown) => {
  if (error instanceof WorkflowControlError) return error.message;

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
