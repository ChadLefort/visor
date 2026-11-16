import { type Run, runWaitingWords } from '@visor/shared/orchestration';
import { isChat, type Ticket, type TicketStatus } from '@visor/shared/types';

type RunState = Run['state'];

/** The status icon each state of a run shows, wherever a run shows: the panel, a report, a row. */
const RUN_STATUS = {
  working: { status: 'running', label: 'Working' },
  waiting: { status: 'waiting', label: 'Waiting for you' },
  'handed-back': { status: 'completed', label: 'Handed back' },
  stopped: { status: 'stopped', label: 'Stopped' },
  failed: { status: 'blocked', label: 'Failed' },
} as const satisfies Record<RunState, { status: TicketStatus; label: string }>;

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** A run's status icon and its label, like "Asks a question" while it waits. */
export const runStatus = ({ state, waiting }: Pick<Run, 'state' | 'waiting'>) =>
  state === 'waiting' && waiting
    ? { status: RUN_STATUS.waiting.status, label: sentence(runWaitingWords(waiting)) }
    : RUN_STATUS[state];

const STATE_WORDS: Partial<Record<RunState, string>> = {
  'handed-back': 'Handed back',
  stopped: 'Stopped',
  failed: 'Failed',
};

/**
 * A run's one line under its title: its stage, its project when it isn't the orchestrator's, and
 * what it waits for or how it ended.
 */
export const runDetail = (run: Run, project: string | undefined) =>
  [
    run.stage,
    project,
    run.state === 'waiting' ? runWaitingWords(run.waiting ?? 'question') : STATE_WORDS[run.state],
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * A run's status from its own conversation, for a row under its orchestrator: a chat that went
 * quiet has finished its part, and one that asked something waits.
 */
export const runRowStatus = (run: Ticket): { status: TicketStatus; label?: string } => {
  if (run.question) return { status: 'waiting', label: 'Asked you' };

  if (run.status === 'waiting' && isChat(run)) return { status: 'completed', label: 'Finished' };

  return { status: run.status };
};

/** Whose run a row is, for its name where it isn't under its orchestrator's row. */
export const runOfLabel = ({ runOf }: Pick<Ticket, 'runOf'>) =>
  runOf && `a run of ${runOf.summary}`;

/** Whether the owner can still stop it. */
export const canStopRun = ({ state }: Pick<Run, 'state'>) =>
  state === 'working' || state === 'waiting';

/**
 * Why an orchestrator needs the owner for its runs, after the first that waits, like "Update the
 * loader tests asks a question and 1 more".
 */
const runsWaitingReason = ({ runsWaiting }: Pick<Ticket, 'runsWaiting'>) => {
  const [first, ...rest] = runsWaiting ?? [];

  if (!first) return undefined;

  const reason = `${first.summary} ${runWaitingWords(first.kind)}`;

  return rest.length ? `${reason} and ${rest.length} more` : reason;
};

/**
 * Why an orchestrator is in Needs you, in its row: a run that waits, or the split it proposed, as
 * the server asks it, like "Split into 3 conversations?".
 */
export const orchestratorReason = (item: Pick<Ticket, 'runsWaiting' | 'lane' | 'question'>) =>
  runsWaitingReason(item) ?? (item.lane === 'split' ? item.question : undefined);

/** How many runs wait, for the stage bar, like "1 run needs you". */
export const runsNeedYou = ({ runsWaiting }: Pick<Ticket, 'runsWaiting'>) => {
  const count = runsWaiting?.length ?? 0;

  if (!count) return undefined;

  return count === 1 ? '1 run needs you' : `${count} runs need you`;
};

/** The split card's button: every line for a new split, or the ones a split under way adds. */
export const startLabel = (count: number, more: boolean) => {
  if (more) return `Start ${count} more`;

  return count === 1 ? 'Start 1 conversation' : `Start ${count} conversations`;
};
