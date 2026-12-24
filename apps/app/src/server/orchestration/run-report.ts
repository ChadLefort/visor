import type { Context } from '@earendil-works/chord/context';
import { defineTask } from '@earendil-works/pi-durable';
import type { Conversation, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { hasStages } from '@visor/shared/chats/ticket';
import type { LinkedWaiting, RunState, TicketState } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { RequestError } from '@visor/shared/responses';
import { canCarryOn, runWaitingWords } from '@visor/shared/workflow/orchestration';
import { fallbackStageName, findStage } from '@visor/shared/workflow/workflow-config';
import type { WorkflowOf } from '@visor/shared/workflow/workflow-config';

import { clip } from '~/server/chats/text';
import { lastAssistantText, pendingQuestion } from '~/server/chats/turn-end';
import { abortTask } from '~/server/runtime/harness';
import { requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import { noteRuns, RUN_REPORT_ENTRY, runCopy, SplitDoc } from './documents';
import type { StoredRun } from './documents';
import type { NewsOfRun, RunNews } from './run-news';
import type { RunWatchInput } from './split';

const logger = getLogger(['visor', 'orchestration', 'run-report']);

export type RunRead = {
  ticket: TicketState;
  messages: Message[];
  busy: boolean;
  waits?: string;
};

type RunReportDependencies = {
  readRun: (key: string) => Promise<RunRead | null>;
  waitForIdle: (key: string, ms: number, context: Context) => Promise<boolean>;
  conversationFor: (key: string) => Promise<Conversation>;
  readWorkflows: () => Promise<WorkflowOf>;
  lookRemote: (input: RunWatchInput) => Promise<RunLook | undefined>;
  newsOf: RunNews;
  landRemote: (input: RunWatchInput, look: RunLook) => Promise<RunLook>;
  stored: (
    orchestrator: Conversation,
    key: string,
  ) => Promise<{ item?: StoredItem; run?: StoredRun; chat?: boolean }>;
  finishMove: (input: RunWatchInput, run: StoredRun, look: RunLook) => Promise<MoveOutcome>;
  noteRunState: (key: string, state: RunState) => Promise<void>;
  isSending: (key: string) => boolean;
  pollMs?: number;
  idlePollMs?: number;
};

export type RunLook = {
  state: RunState;
  waiting?: LinkedWaiting;
  stage?: string;
  branch?: string;
  question?: string;
  answer?: string;
  head?: string;
  landed?: string;
  dirty?: true;
  heard?: string[];
  unheard?: string[];
  note?: string;
  provider?: string;
  mark: string;
};

export type MoveOutcome = 'moved' | 'waiting' | { kept: string; stopped?: true };

const WAITING: Partial<Record<TicketState['status'], LinkedWaiting>> = {
  approval: 'approval',
  blocked: 'blocked',
};

const stateOf = (
  { ticket, messages, busy }: RunRead,
  question: string | undefined,
): Pick<RunLook, 'state' | 'waiting'> => {
  if (ticket.failure) return { state: 'waiting', waiting: 'failure' };

  if (question) return { state: 'waiting', waiting: 'question' };

  const waiting = WAITING[ticket.status];

  if (waiting && !busy) return { state: 'waiting', waiting };

  if (ticket.status === 'stopped') return { state: 'stopped' };

  if (ticket.status === 'running' || busy) return { state: 'working' };

  // Staged work hands back once its last stage is reported; a quiet one waits on the owner. A chat
  // hands back when its turn ends without a question.
  if (!hasStages(ticket) || ticket.status === 'completed') return { state: 'handed-back' };

  return messages.length ? { state: 'waiting', waiting: 'question' } : { state: 'working' };
};

export const moveLine = (token: string) => `Move: ${token}`;

export const movesIn = (text: string) => {
  const token = /^Move: ([a-z0-9-]{1,40})$/m.exec(text)?.[1];

  return token ? [token] : [];
};

// The moves a run was asked to wrap up for, newest last. A settled run has handled every message
// it was sent, those included. A few, so a later message naming another can't hide the real one.
const heardOf = (messages: RunRead['messages']) => {
  const tokens = messages.flatMap((message) =>
    message.role === 'user' ? movesIn(message.text) : [],
  );

  return tokens.length ? tokens.slice(-5) : undefined;
};

const STAGE_REPORTED: ReadonlySet<TicketState['status']> = new Set(['completed', 'blocked']);

const answerOf = ({ ticket, messages }: RunRead) => {
  const asked = messages.findLastIndex(({ role, text }) => role === 'user' && movesIn(text).length);
  const since = messages.slice(asked + 1);
  const reported = since.findLastIndex((message) => message.toolName === 'stage');
  const hasReported = STAGE_REPORTED.has(ticket.status) && (asked < 0 || reported >= 0);

  return (
    lastAssistantText(since.slice(reported + 1)) ??
    (hasReported
      ? ticket.results.findLast(({ outcome }) => outcome !== 'skipped')?.summary
      : undefined) ??
    lastAssistantText(since)
  );
};

export const lookOf = (read: RunRead, workflowOf: WorkflowOf): RunLook => {
  const { ticket, messages, busy } = read;
  const waits = ticket.status === 'running' || busy ? undefined : read.waits;
  // Suggested replies end a chat's turn without asking, so only a question holds it.
  const question = pendingQuestion(messages)?.question ?? waits;
  const { state, waiting } = stateOf(read, question);
  const answer = answerOf(read);
  const workflow = workflowOf(ticket.workflow);

  return {
    state,
    ...(waiting ? { waiting } : {}),
    ...(hasStages(ticket)
      ? { stage: findStage(workflow, ticket.stage)?.name ?? fallbackStageName(ticket.stage) }
      : {}),
    ...(ticket.branch ? { branch: ticket.branch } : {}),
    ...(ticket.provider ? { provider: ticket.provider } : {}),
    ...(question ? { question } : {}),
    ...(answer ? { answer } : {}),
    ...(heardOf(messages) ? { heard: heardOf(messages) } : {}),
    mark: `${state}:${waiting ?? ''}:${ticket.status}:${ticket.stage}:${messages.at(-1)?.id ?? ''}`,
  };
};

const STATE_WORDS: Record<RunState, string> = {
  working: 'is working',
  waiting: 'waits on the owner',
  'handed-back': 'handed its work back',
  stopped: 'was stopped',
  failed: "couldn't go on",
  moved: 'moved to another instance',
};

const STAGE_SETTLED =
  'No run is still working. Look over what they handed back, send a run more work by calling `run` with `message` if its part falls short, and report this stage once every part is in.';

const CHAT_SETTLED =
  'No run is still working. Look over what they handed back and tell the owner where each part stands: send a run more work by calling `run` with `message` if its part falls short, or take one further with `continue` when the owner asks.';

type Wake = { waits: boolean; last: boolean; chat?: boolean };

// The first paragraph is for the model; the transcript shows the rest under the run's title.
const reportContent = (run: StoredRun, look: RunLook, wake: Wake) => {
  const words =
    look.state === 'waiting' && look.waiting
      ? runWaitingWords(look.waiting)
      : STATE_WORDS[look.state];

  const lead = [
    `The run "${run.title}" (${run.key}) ${words}${look.stage ? `, in ${look.stage}` : ''}.`,
    wake.waits
      ? 'Bring what it needs to the owner here, then pass their answer back by calling `run` with `message`.'
      : undefined,
    wake.last && !wake.waits ? (wake.chat ? CHAT_SETTLED : STAGE_SETTLED) : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  const body = [
    look.note,
    look.answer,
    look.question ? `It asks: ${look.question}` : undefined,
    look.branch && look.state === 'handed-back'
      ? `Its work is on the branch \`${look.branch}\`.`
      : undefined,
  ]
    .filter(Boolean)
    .join('\n\n');

  return `${lead}\n\n${clip(body || `It ${words}.`, MAX_MESSAGE_LENGTH)}`;
};

// A run is watched while it can still say something its orchestrator is waiting to hear: staged
// work while it's on its split lane, or a chat that started runs, whatever the chat goes on to be.
const watching = (item: StoredItem, run: StoredRun, chat: boolean) =>
  (chat || (item.status !== 'completed' && Boolean(item.lane))) &&
  run.state !== 'stopped' &&
  run.state !== 'failed' &&
  run.state !== 'moved';

const record = async (tx: Tx, orchestrator: Conversation, key: string, look: RunLook) => {
  const item = await requireItem(tx, orchestrator.id);
  const split = await tx.doc(SplitDoc, orchestrator.id);
  const run = split.runs.find((each) => each.key === key);

  const chat = split.mode === 'chat';

  if (!run || !watching(item, run, chat)) return { run: undefined };

  const working = look.state === 'working';
  const fresh = !working && run.reported !== look.mark;
  const before = run.state;

  run.state = look.state;

  // Each new thing it waits on starts a new wait, which the owner hears about once.
  if (look.waiting && fresh) run.waitingSince = new Date().toISOString();
  else if (!look.waiting) delete run.waitingSince;

  if (look.waiting) run.waiting = look.waiting;
  else delete run.waiting;

  if (look.stage) run.stage = look.stage;

  if (look.provider) run.provider = look.provider;

  if (look.note) run.note = look.note;
  else delete run.note;

  if (look.branch) run.branch = look.branch;

  if (look.landed) run.landed = look.landed;

  // A chat's run here stops where its line says, until it carries on.
  if (canCarryOn(run)) run.stoppedAt = run.stopsAfter;
  else delete run.stoppedAt;

  noteRuns(item, split.runs);

  // The run that settles last, however it got there, wakes the agent to look over what came back.
  const last =
    !working &&
    (before === 'working' || before === 'waiting') &&
    !split.runs.some((each) => each.state === 'working');

  return {
    run: fresh ? runCopy(run) : undefined,
    wake: { waits: look.state === 'waiting', last, ...(chat ? { chat } : {}) },
  };
};

const reportMessage = (run: StoredRun, look: RunLook, wake: Wake) => ({
  content: reportContent(run, look, wake),
  requestId: `run-report:${run.key}:${look.mark}`,
  entry: {
    kind: RUN_REPORT_ENTRY,
    data: {
      run: run.key,
      title: run.title,
      state: look.state,
      ...(look.waiting ? { waiting: look.waiting } : {}),
      ...(look.question ? { question: look.question } : {}),
      ...(run.instance ? { instance: { ...run.instance } } : {}),
    },
  },
});

// Only a report that wakes the agent starts a turn; the rest join its context for later.
const deliver = async (
  orchestrator: Conversation,
  run: StoredRun,
  look: RunLook,
  wake: Wake,
  context: Context,
) => {
  const { content, requestId, entry } = reportMessage(run, look, wake);

  await orchestrator.submit(
    wake.waits || wake.last
      ? { type: 'input', whenBusy: 'followUp', content, requestId, entry }
      : {
          type: 'write',
          requestId,
          entry: { ...entry, model: [{ role: 'user', content, timestamp: Date.now() }] },
        },
    context,
  );
};

const notFound = (error: unknown) => error instanceof RequestError && error.code === 'not-found';

const GONE: RunLook = { state: 'stopped', mark: 'gone' };

type LookedAt = { orchestrator: Conversation | null; look?: RunLook; news?: NewsOfRun };

const lookAt = async (
  dependencies: RunReportDependencies,
  input: RunWatchInput,
): Promise<LookedAt> => {
  const orchestrator = await dependencies
    .conversationFor(input.orchestrator)
    .catch((error: unknown) => {
      if (notFound(error)) return null;

      throw error;
    });

  if (!orchestrator) return { orchestrator };

  // A run on another instance is never gone for not answering: that's only no news.
  if (input.instance) {
    const at = (await dependencies.stored(orchestrator, input.run)).run?.instance?.key;
    const news = at ? await dependencies.newsOf(input.instance, at) : undefined;
    const listening = { orchestrator, ...(news ? { news } : {}) };
    const look = await dependencies.lookRemote(input);

    if (!look || dependencies.isSending(input.run)) return listening;

    return { ...listening, look: await dependencies.landRemote(input, look) };
  }

  const read = await dependencies.readRun(input.run).catch(() => undefined);

  if (read === undefined) return { orchestrator };

  return {
    orchestrator,
    look: read ? lookOf(read, await dependencies.readWorkflows()) : GONE,
  };
};

// Notes that the report for this state went in, once it has: a stop between the two sends it again,
// and its request id keeps the conversation from reading it twice.
const markReported = (orchestrator: Conversation, key: string, mark: string, context: Context) =>
  orchestrator.commit(async (tx) => {
    const run = (await tx.doc(SplitDoc, orchestrator.id)).runs.find((each) => each.key === key);

    if (run) run.reported = mark;
  }, context);

type Watched = {
  dependencies: RunReportDependencies;
  input: RunWatchInput;
  orchestrator: Conversation;
  look: RunLook;
  context: Context;
};

const settled = async ({ dependencies, input, orchestrator, look, context }: Watched) => {
  const outcome = await orchestrator.commit(
    (tx) => record(tx, orchestrator, input.run, look),
    context,
  );

  if (!outcome.wake) return false;

  if (outcome.run) {
    await deliver(orchestrator, outcome.run, look, outcome.wake, context);
    await markReported(orchestrator, input.run, look.mark, context);
  }

  if (!input.instance && look.mark !== GONE.mark) {
    await dependencies.noteRunState(input.run, look.state);
  }

  // Handed back, it has nothing more to say until it's sent more work, which watches it again.
  return look.state !== 'handed-back' && look.mark !== GONE.mark;
};

// A run asked to wrap up for a move goes on elsewhere once it settled after handling that message;
// a settle from a turn that began before it doesn't count. Kept where it is, it reports once as it
// stands, with why it didn't move.
const moveStep = async (
  dependencies: RunReportDependencies,
  input: RunWatchInput,
  run: StoredRun,
  look: RunLook,
): Promise<RunLook | 'waiting' | 'moved'> => {
  const pending = run.move && !run.move.done ? run.move : undefined;

  if (!pending) return look;

  const over = look.state === 'failed' || look.state === 'stopped';
  const told = look.heard?.includes(pending.token) || look.unheard?.includes(pending.token);

  if (!pending.next && !over && !told) return 'waiting';

  // Whatever goes wrong keeps the run where it is, never leaving a move nothing finishes.
  const moved = await dependencies
    .finishMove(input, run, look)
    .catch((error: unknown): MoveOutcome => {
      logger.warning('The move of run {run} could not be finished: {error}', {
        run: run.key,
        error,
      });

      return { kept: "It wasn't moved: something went wrong on this instance." };
    });

  if (moved === 'moved' || moved === 'waiting') return moved;

  // Its branch wasn't landed while the move was under way; kept here, it lands now, so the run
  // never reads as handing back a branch that isn't here.
  const landed = await dependencies.landRemote(input, look);

  return { ...landed, note: moved.kept, ...(moved.stopped ? { state: 'stopped' as const } : {}) };
};

export const createRunReportTask = (dependencies: RunReportDependencies) => {
  const poll = dependencies.pollMs ?? 3000;
  const idlePoll = dependencies.idlePollMs ?? 30_000;

  return defineTask<RunWatchInput, { phase: 'wait' }, string>({
    name: 'durable.run-report',
    version: 1,
    initial: () => ({ phase: 'wait' }),
    phases: {
      wait: async (task, runtime, context) => {
        const { run, instance } = task.input;
        const now = runtime.now();
        const sleep = (until: number) => runtime.sleepUntil(until, { phase: 'wait' }, context);

        const finish = (result: string) =>
          runtime.commit(
            () => ({ status: 'terminal', outcome: { status: 'completed', result } }) as const,
            context,
          );

        const { orchestrator, look, news } = await lookAt(dependencies, task.input);

        const rest = async (ms = news?.within(idlePoll) ?? idlePoll) => {
          if (!news) return sleep(runtime.now() + ms);

          await news.changed(ms, context);

          return sleep(runtime.now());
        };

        if (!orchestrator) return finish('orchestrator gone');

        const stored = await dependencies.stored(orchestrator, run);

        if (
          !stored.item ||
          !stored.run ||
          !watching(stored.item, stored.run, Boolean(stored.chat))
        ) {
          return finish('done');
        }

        if (!look) return rest(idlePoll);

        if (look.state === 'working') {
          if (stored.run.state !== 'working' || stored.run.note !== look.note) {
            await orchestrator.commit((tx) => record(tx, orchestrator, run, look), context);
          }

          if (look.note) return rest(idlePoll);

          if (instance) return rest(news?.settling ? poll : undefined);

          const idle = await dependencies.waitForIdle(run, idlePoll, context);

          return sleep(runtime.now() + (idle ? poll : 0));
        }

        const seen = await moveStep(dependencies, task.input, stored.run, look);

        if (seen === 'waiting') return sleep(now + idlePoll);

        if (seen === 'moved') return finish('moved');

        // Nothing new: a run that handed back already said so, and its watch is over.
        if (stored.run.reported === seen.mark) {
          return seen.state === 'handed-back' ? finish('settled') : rest();
        }

        const more = await settled({
          dependencies,
          input: task.input,
          orchestrator,
          look: seen,
          context,
        });

        return more ? rest() : finish('settled');
      },
    },
    abort: abortTask,
  });
};
