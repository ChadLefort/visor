import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { TaskRuntime } from '@earendil-works/pi-durable';
import type { CreateTicket } from '@visor/shared/chats/ticket';
import { isMissing } from '@visor/shared/fs-errors';
import { JIRA_KEY, jiraInProgressJql } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';
import { lenient, LooseFlagSchema, LooseTextSchema, parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { capture } from '~/lib/processes/capture';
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

const jiraArgs = (jql: string) => [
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

const IssuesSchema = z.union([
  z.array(z.unknown()),
  z.pipe(
    z.object({ issues: z.array(z.unknown()) }),
    z.transform(({ issues }) => issues),
  ),
]);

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

export const parseJiraIssues = (raw: string): CreateTicket[] => {
  const issues = parseOrThrow(
    IssuesSchema,
    JSON.parse(raw),
    () => new Error('Unexpected Jira response; cursor was not advanced.'),
  );

  return issues.map((value) => parseJiraIssueRecord(value));
};

export const JIRA_READ_FAILED = 'Jira read failed. Check JIRA_API_TOKEN and the jira CLI login.';

// oxlint-disable-next-line visor/comments
/**
 * How a Jira read failed, told apart only by how the call ended. jira exits 1 for a refused
 * token, no network and a bad query alike, and what it prints can hold credentials.
 */
export type JiraReadFailureKind = 'missing' | 'slow' | 'rest' | 'other';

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
  rest: JIRA_READ_FAILED,
  other:
    "The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira.",
};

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
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    // Bun can't start a command it can't find, and says so with ENOENT.
    throw new JiraReadFailure(isMissing(error) ? 'missing' : 'other', {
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

export type JiraReader = (signal: AbortSignal, board: JiraBoard) => Promise<CreateTicket[]>;

export type JiraTicketReader = (
  key: string,
  board: JiraBoard,
  signal: AbortSignal,
) => Promise<CreateTicket | undefined>;

export const createInProgressReader =
  (jira = 'jira'): JiraReader =>
  async (signal, board) => {
    const jql = jiraInProgressJql(board);

    return jql ? readIssues(jira, jql, signal) : [];
  };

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
) => {
  const board = await readBoard();
  const issues = await read(runtime.signal, board);
  const previous = await runtime.snapshot(JiraDoc, runtime.conversationId, context);

  if (issues.length >= JIRA_PAGE_LIMIT) {
    throw new RequestError(
      'unavailable',
      'Jira result reached the CLI page limit; narrow the query before enabling intake.',
    );
  }

  const query = jiraInProgressJql(inOrder(board)) ?? '';
  const seen = seenBefore(issues, query, previous);
  const waiting = await startNew(issues, seen, intake);
  const waitingKeys = waiting.map(({ key }) => key);

  await runtime.commit(async (tx) => {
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

// Messages written for the owner, like a missing repository setting, are shown as they are, and a
// failed read says what it can. Anything else may carry CLI output, so it stays generic.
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
) =>
  defineTask<Record<string, never>, WatchState, string>({
    name: 'sdlc.jira-watch',
    version: 1,
    initial: () => ({ phase: 'poll', at: Date.now() }),
    phases: {
      poll: async (_task, runtime, context) => {
        try {
          await pollJira(runtime, context, intervalMs, intake, read, readBoard);
        } catch (error) {
          await recordPollFailure(runtime, context, intervalMs, error);
        }
      },
    },
    abort: abortTask,
  });
