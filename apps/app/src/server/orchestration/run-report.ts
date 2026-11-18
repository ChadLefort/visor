import type { Context } from '@earendil-works/chord/context';
import { type Conversation, defineTask, type Tx } from '@earendil-works/pi-durable';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import { runWaitingWords } from '@visor/shared/orchestration';
import { RequestError } from '@visor/shared/responses';
import {
  hasStages,
  type LinkedWaiting,
  type Message,
  type RunState,
  type TicketState,
} from '@visor/shared/types';
import { fallbackStageName, findStage, type WorkflowOf } from '@visor/shared/workflow-config';

import { clip } from '@/server/chats/text';
import { lastAssistantText, pendingQuestion } from '@/server/chats/turn';
import { abortTask } from '@/server/runtime/harness';
import { requireItem, type StoredItem } from '@/server/workflow/documents';

import { noteRuns, RUN_REPORT_ENTRY, runCopy, SplitDoc, type StoredRun } from './documents';
import type { RunWatchInput } from './split';

/** A run as its watcher reads it: its ticket's state and its latest messages. */
export type RunRead = { ticket: TicketState; messages: Message[] };

type RunReportDependencies = {
  /** The run, or null once it's gone. */
  readRun: (key: string) => Promise<RunRead | null>;
  waitForIdle: (key: string, ms: number, context: Context) => Promise<boolean>;
  conversationFor: (key: string) => Promise<Conversation>;
  readWorkflows: () => Promise<WorkflowOf>;
  /** How a run on another instance stands there, or nothing when it didn't answer. */
  lookRemote: (input: RunWatchInput) => Promise<RunLook | undefined>;
  /** Brings a run's branch from another instance home before it counts as handed back. */
  landRemote: (input: RunWatchInput, look: RunLook) => Promise<RunLook>;
  /**
   * The orchestrator and its record of the run as last committed, read without a commit, and
   * whether a chat started its runs.
   */
  stored: (
    orchestrator: Conversation,
    key: string,
  ) => Promise<{ item?: StoredItem; run?: StoredRun; chat?: boolean }>;
  /** Finishes a run's move once it settled after being asked to wrap up. */
  finishMove: (input: RunWatchInput, run: StoredRun, look: RunLook) => Promise<MoveOutcome>;
  /** Keeps a run here told where it stands as a run. */
  noteRunState: (key: string, state: RunState) => Promise<void>;
  /** How long to wait between looks, which tests shorten. */
  pollMs?: number;
  idlePollMs?: number;
};

/** Where a run stands now, as the conversation that started it keeps it. */
export type RunLook = {
  state: RunState;
  waiting?: LinkedWaiting;
  stage?: string;
  branch?: string;
  question?: string;
  answer?: string;
  /** The commit at its branch's tip, for a run on another instance. */
  head?: string;
  /** The tip of a run's branch from another instance once it landed here. */
  landed?: string;
  /** Its worktree has changes not committed, for a run on another instance. */
  dirty?: true;
  /** The moves it was asked to wrap up for and has handled, newest last, by each move's token. */
  heard?: string[];
  /** What stands in its way, in plain words. */
  note?: string;
  /** The provider of the model it runs on. */
  provider?: string;
  /** What changes each time it has something new to say. */
  mark: string;
};

/** A move done, still waiting on the run taking its place, or kept from happening, with why. */
export type MoveOutcome = 'moved' | 'waiting' | { kept: string; stopped?: true };

const WAITING: Partial<Record<TicketState['status'], LinkedWaiting>> = {
  approval: 'approval',
  blocked: 'blocked',
};

const stateOf = (
  { ticket, messages }: RunRead,
  question: string | undefined,
): Pick<RunLook, 'state' | 'waiting'> => {
  if (ticket.failure) return { state: 'waiting', waiting: 'failure' };

  if (question) return { state: 'waiting', waiting: 'question' };

  const waiting = WAITING[ticket.status];

  if (waiting) return { state: 'waiting', waiting };

  if (ticket.status === 'stopped') return { state: 'stopped' };

  if (ticket.status === 'running') return { state: 'working' };

  // Staged work hands back once its last stage is reported; a quiet one waits on the owner. A chat
  // hands back when its turn ends without a question.
  if (!hasStages(ticket) || ticket.status === 'completed') return { state: 'handed-back' };

  return messages.length ? { state: 'waiting', waiting: 'question' } : { state: 'working' };
};

/** The line that names a move, by its token, in the message asking a run to wrap up for it. */
export const moveLine = (token: string) => `Move: ${token}`;

// The moves a run was asked to wrap up for, newest last. A settled run has handled every message
// it was sent, those included. A few, so a later message naming another can't hide the real one.
const heardOf = (messages: RunRead['messages']) => {
  const tokens = messages.flatMap((message) => {
    const token =
      message.role === 'user' ? /^Move: ([a-z0-9-]{1,40})$/m.exec(message.text)?.[1] : undefined;

    return token ? [token] : [];
  });

  return tokens.length ? tokens.slice(-5) : undefined;
};

/** How a run here stands, from its ticket and its latest messages. */
export const lookOf = (read: RunRead, workflowOf: WorkflowOf): RunLook => {
  const { ticket, messages } = read;
  // Suggested replies end a chat's turn without asking, so only a question holds it.
  const question = pendingQuestion(messages)?.question;
  const { state, waiting } = stateOf(read, question);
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
    ...(lastAssistantText(messages) ? { answer: lastAssistantText(messages) } : {}),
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
  'No run is still working. Look over what they handed back, send a run more work with `message_run` if its part falls short, and report this stage once every part is in.';

const CHAT_SETTLED =
  'No run is still working. Look over what they handed back and tell the owner where each part stands: send a run more work with `message_run` if its part falls short, or take one further with `carry_on_run` when the owner asks.';

/** What a report wakes the agent for, and whether it reports to a chat, which has no stage. */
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
      ? 'Bring what it needs to the owner here, then pass their answer back with `message_run`.'
      : undefined,
    wake.last && !wake.waits ? (wake.chat ? CHAT_SETTLED : STAGE_SETTLED) : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  const body = [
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

// Keeps the run's record and the runs that wait on the owner in step with what the run is doing.
// The report wakes the agent when the run needs the owner, or when it leaves no run working.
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

  // A chat's run here stops where its line says, until it carries on; one on another instance
  // follows that instance's plan.
  if (look.state === 'handed-back' && run.stopsAfter && !run.instance)
    run.stoppedAt = run.stopsAfter;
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

// A run that's gone counts as stopped.
const GONE: RunLook = { state: 'stopped', mark: 'gone' };

// The conversation to report to, or nothing once it's gone, and how the run looks, or nothing when
// it can't be read now.
const lookAt = async (dependencies: RunReportDependencies, input: RunWatchInput) => {
  const orchestrator = await dependencies
    .conversationFor(input.orchestrator)
    .catch((error: unknown) => {
      if (notFound(error)) return null;

      throw error;
    });

  if (!orchestrator) return { orchestrator };

  // A run on another instance is never gone for not answering: that's only no news.
  if (input.instance) {
    const look = await dependencies.lookRemote(input);

    return { orchestrator, look: look && (await dependencies.landRemote(input, look)) };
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

// Records a settled run and reports it once; true while there's more to watch for.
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

  if (!input.instance && look.mark !== GONE.mark)
    await dependencies.noteRunState(input.run, look.state);

  // Handed back, it has nothing more to say until it's sent more work, which watches it again.
  return look.state !== 'handed-back' && look.mark !== GONE.mark;
};

/**
 * Watches one run of a split, and reports to the conversation that started it each time the run's
 * turn settles or it starts waiting on the owner. Only a report that needs the owner, or the one
 * that leaves no run working, starts a turn; the rest join its context quietly. It ends once the
 * run hands back or stops, or its orchestrator leaves the split lane, and commits only on news.
 */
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

  if (!look.heard?.includes(pending.token)) return 'waiting';

  // Whatever goes wrong keeps the run where it is, never leaving a move nothing finishes.
  const moved = await dependencies.finishMove(input, run, look).catch((): MoveOutcome => ({
    kept: "It wasn't moved: something went wrong on this instance.",
  }));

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

        const { orchestrator, look } = await lookAt(dependencies, task.input);

        if (!orchestrator) return finish('orchestrator gone');

        const stored = await dependencies.stored(orchestrator, run);

        if (!stored.item || !stored.run || !watching(stored.item, stored.run, Boolean(stored.chat)))
          return finish('done');

        if (!look) return sleep(now + idlePoll);

        if (look.state === 'working') {
          // Working again, as after the owner answered it there, or held up with a new note.
          if (stored.run.state !== 'working' || stored.run.note !== look.note)
            await orchestrator.commit((tx) => record(tx, orchestrator, run, look), context);

          // One on another instance is looked at again after a while; one here once it settles.
          const idle = !instance && (await dependencies.waitForIdle(run, idlePoll, context));

          return sleep(runtime.now() + (instance ? idlePoll : idle ? poll : 0));
        }

        const seen = await moveStep(dependencies, task.input, stored.run, look);

        if (seen === 'waiting') return sleep(now + idlePoll);

        if (seen === 'moved') return finish('moved');

        // Nothing new: a run that handed back already said so, and its watch is over.
        if (stored.run.reported === seen.mark)
          return seen.state === 'handed-back' ? finish('settled') : sleep(now + idlePoll);

        const more = await settled({
          dependencies,
          input: task.input,
          orchestrator,
          look: seen,
          context,
        });

        return more ? sleep(now + idlePoll) : finish('settled');
      },
    },
    abort: abortTask,
  });
};
