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
import { requireItem } from '@/server/workflow/documents';

import { noteRunsWaiting, RUN_REPORT_ENTRY, runCopy, SplitDoc, type StoredRun } from './documents';
import type { RunWatchInput } from './split';

/** A run as its watcher reads it: its ticket's state and its latest messages. */
export type RunRead = { ticket: TicketState; messages: Message[] };

type RunReportDependencies = {
  /** The run, or null once it's gone. */
  readRun: (key: string) => Promise<RunRead | null>;
  waitForIdle: (key: string, ms: number, context: Context) => Promise<boolean>;
  conversationFor: (key: string) => Promise<Conversation>;
  readWorkflows: () => Promise<WorkflowOf>;
  /** How long to wait between looks, which tests shorten. */
  pollMs?: number;
  idlePollMs?: number;
};

const RETRY_MS = 60_000;

/** Where a run stands now, as the conversation that started it keeps it. */
type RunLook = {
  state: RunState;
  waiting?: LinkedWaiting;
  stage?: string;
  branch?: string;
  question?: string;
  answer?: string;
  /** What changes each time it has something new to say. */
  mark: string;
};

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

const lookOf = (read: RunRead, workflowOf: WorkflowOf): RunLook => {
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
    ...(question ? { question } : {}),
    ...(lastAssistantText(messages) ? { answer: lastAssistantText(messages) } : {}),
    mark: `${state}:${waiting ?? ''}:${ticket.status}:${ticket.stage}:${messages.at(-1)?.id ?? ''}`,
  };
};

const STATE_WORDS: Record<RunState, string> = {
  working: 'is working',
  waiting: 'waits on the owner',
  'handed-back': 'handed its work back',
  stopped: 'was stopped',
  failed: "couldn't go on",
};

// The first paragraph is for the model; the transcript shows the rest under the run's title.
const reportContent = (run: StoredRun, look: RunLook, wake: { waits: boolean; last: boolean }) => {
  const words =
    look.state === 'waiting' && look.waiting
      ? runWaitingWords(look.waiting)
      : STATE_WORDS[look.state];

  const lead = [
    `The run "${run.title}" (${run.key}) ${words}${look.stage ? `, in ${look.stage}` : ''}.`,
    wake.waits
      ? 'Bring what it needs to the owner here, then pass their answer back with `message_run`.'
      : undefined,
    wake.last && !wake.waits
      ? 'No run is still working. Look over what they handed back, send a run more work with `message_run` if its part falls short, and report this stage once every part is in.'
      : undefined,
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

// Keeps the run's record and the runs that wait on the owner in step with what the run is doing.
// The report wakes the agent when the run needs the owner, or when it leaves no run working.
const record = async (tx: Tx, orchestrator: Conversation, key: string, look: RunLook) => {
  const item = await requireItem(tx, orchestrator.id);
  const split = await tx.doc(SplitDoc, orchestrator.id);
  const run = split.runs.find((each) => each.key === key);

  if (!run || run.state === 'stopped' || run.state === 'failed') return { run: undefined };

  const working = look.state === 'working';
  const fresh = !working && run.reported !== look.mark;
  const before = run.state;

  run.state = look.state;

  if (!working) run.reported = look.mark;

  // Each new thing it waits on starts a new wait, which the owner hears about once.
  if (look.waiting && fresh) run.waitingSince = new Date().toISOString();
  else if (!look.waiting) delete run.waitingSince;

  if (look.waiting) run.waiting = look.waiting;
  else delete run.waiting;

  if (look.stage) run.stage = look.stage;

  if (look.branch) run.branch = look.branch;

  noteRunsWaiting(item, split.runs);

  // The run that settles last, however it got there, wakes the agent to look over what came back.
  const last =
    !working &&
    (before === 'working' || before === 'waiting') &&
    !split.runs.some((each) => each.state === 'working');

  return {
    run: fresh ? runCopy(run) : undefined,
    wake: { waits: look.state === 'waiting', last },
  };
};

const reportMessage = (run: StoredRun, look: RunLook, wake: { waits: boolean; last: boolean }) => ({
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
    },
  },
});

// Only a report that wakes the agent starts a turn; the rest join its context for later.
const deliver = async (
  orchestrator: Conversation,
  run: StoredRun,
  look: RunLook,
  wake: { waits: boolean; last: boolean },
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

  const read = await dependencies.readRun(input.run).catch(() => undefined);

  if (read === undefined) return { orchestrator };

  return {
    orchestrator,
    look: read ? lookOf(read, await dependencies.readWorkflows()) : GONE,
  };
};

/**
 * Watches one run of a split, and reports to the conversation that started it each time the run's
 * turn settles or it starts waiting on the owner. Only a report that needs the owner, or the one
 * that leaves no run working, starts a turn; the rest join its context quietly.
 */
export const createRunReportTask = (dependencies: RunReportDependencies) => {
  const poll = dependencies.pollMs ?? 3000;
  const idlePoll = dependencies.idlePollMs ?? 30_000;

  // `working` notes the run's record already says so, so a long turn commits that once.
  return defineTask<RunWatchInput, { phase: 'wait'; working?: true }, string>({
    name: 'durable.run-report',
    version: 1,
    initial: () => ({ phase: 'wait' }),
    phases: {
      wait: async (task, runtime, context) => {
        const { run } = task.input;
        const { checkpoint } = task.state;
        const now = runtime.now();

        const finish = (result: string) =>
          runtime.commit(
            () => ({ status: 'terminal', outcome: { status: 'completed', result } }) as const,
            context,
          );

        const { orchestrator, look } = await lookAt(dependencies, task.input);

        if (!orchestrator) return finish('orchestrator gone');

        if (!look) return runtime.sleepUntil(now + RETRY_MS, checkpoint, context);

        if (look.state === 'working') {
          // Working again, as after the owner answered it there: it no longer waits on them.
          if (!checkpoint.working) {
            const noted = await orchestrator.commit(
              (tx) => record(tx, orchestrator, run, look),
              context,
            );

            if (!noted.wake) return finish('stopped');
          }

          const idle = await dependencies.waitForIdle(run, idlePoll, context);

          return runtime.sleepUntil(
            runtime.now() + (idle ? poll : 0),
            { phase: 'wait', working: true },
            context,
          );
        }

        const outcome = await orchestrator.commit(
          (tx) => record(tx, orchestrator, run, look),
          context,
        );

        // Stopped by the owner or gone, there's nothing more to tell.
        if (!outcome.wake) return finish('stopped');

        if (outcome.run) await deliver(orchestrator, outcome.run, look, outcome.wake, context);

        if (look.mark === GONE.mark) return finish('run gone');

        return runtime.sleepUntil(now + idlePoll, { phase: 'wait' }, context);
      },
    },
    abort: abortTask,
  });
};
