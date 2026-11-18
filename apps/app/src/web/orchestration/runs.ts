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
  moved: { status: 'stopped', label: 'Moved' },
} as const satisfies Record<RunState, { status: TicketStatus; label: string }>;

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

// Where a run the owner moved went, in words, like "Moved to Studio".
const movedWords = ({ movedTo }: Pick<Run, 'movedTo'>) =>
  movedTo ? `Moved to ${movedTo.name}` : RUN_STATUS.moved.label;

/** A run's status icon and its label, like "Asks a question" while it waits. */
export const runStatus = (
  run: Pick<Run, 'state' | 'waiting' | 'movedTo'>,
): { status: TicketStatus; label: string } => {
  if (run.state === 'moved') return { status: 'stopped', label: movedWords(run) };

  return run.state === 'waiting' && run.waiting
    ? { status: RUN_STATUS.waiting.status, label: sentence(runWaitingWords(run.waiting)) }
    : RUN_STATUS[run.state];
};

const STATE_WORDS: Partial<Record<RunState, string>> = {
  'handed-back': 'Handed back',
  stopped: 'Stopped',
  failed: 'Failed',
};

const stateWords = (run: Run) => {
  if (run.state === 'moved') return movedWords(run);

  return run.state === 'waiting'
    ? runWaitingWords(run.waiting ?? 'question')
    : STATE_WORDS[run.state];
};

/** A chat's run's workflow and the stage it stops after, by name. */
export type RunStops = { workflow: string; after: string };

/** Where a run works, as its line names it: its project and its instance, by name, when given. */
export type RunWhere = { project?: string; place?: string };

/**
 * A run's one line under its title: a chat's run's workflow, its stage, its project when it isn't
 * the orchestrator's, the instance it's on, where a chat's run stops, and what it waits for or how
 * it ended. One that stopped where its line says only says so.
 */
export const runDetail = (run: Run, { project, place }: RunWhere, stops?: RunStops) => {
  const stopped = Boolean(stops && run.state === 'handed-back' && run.stoppedAt);

  return [
    stops?.workflow,
    stopped ? undefined : run.stage,
    project,
    place,
    stops && `${stopped ? 'stopped' : 'stops'} after ${stops.after}`,
    stopped ? undefined : stateWords(run),
  ]
    .filter(Boolean)
    .join(' · ');
};

/** Whether a chat's run handed back here, so it can carry on further. */
export const canCarryOn = (run: Pick<Run, 'state' | 'stopsAfter' | 'instance'>) =>
  run.state === 'handed-back' && Boolean(run.stopsAfter) && !run.instance;

/** A chat's runs that handed back branches, in the first project with two or more of them. */
export const combinableRuns = (runs: readonly Run[]) => {
  const ready = runs.filter((run) => canCarryOn(run) && run.branch);

  const first = ready.find(
    (run) => ready.filter((other) => other.project === run.project).length > 1,
  );

  return first ? ready.filter((run) => run.project === first.project) : [];
};

/**
 * A run's status from its own conversation, for a row under its orchestrator: a chat that went
 * quiet has finished its part, and one that asked something waits.
 */
export const runRowStatus = (run: Ticket): { status: TicketStatus; label?: string } => {
  const state = run.runOf?.state;

  // How it ended as a run says more than how its conversation went quiet.
  if (state === 'handed-back' || state === 'stopped' || state === 'failed')
    return RUN_STATUS[state];

  if (run.question) return { status: 'waiting', label: 'Asked you' };

  if (run.status === 'waiting' && isChat(run)) return { status: 'completed', label: 'Finished' };

  return { status: run.status };
};

/** Whose run a row is, for its name where it isn't under its orchestrator's row. */
export const runOfLabel = ({ runOf }: Pick<Ticket, 'runOf'>) =>
  runOf && `a run of ${runOf.summary}${runOf.instance ? ` on ${runOf.instance.name}` : ''}`;

/** Where a run is when it's on another instance, after its title, like "on Studio". */
const onInstance = (instance?: { name: string }) => (instance ? ` on ${instance.name}` : '');

/** Whether the owner can still stop it, or move it to another instance. */
export const canStopRun = ({ state }: Pick<Run, 'state'>) =>
  state === 'working' || state === 'waiting';

/**
 * Why an orchestrator needs the owner for its runs, after the first that waits, like "Update the
 * loader tests asks a question and 1 more".
 */
const runsWaitingReason = ({ runsWaiting }: Pick<Ticket, 'runsWaiting'>) => {
  const [first, ...rest] = runsWaiting ?? [];

  if (!first) return undefined;

  const reason = `${first.summary}${onInstance(first.instance)} ${runWaitingWords(first.kind)}`;

  return rest.length ? `${reason} and ${rest.length} more` : reason;
};

/**
 * Why an orchestrator is in Needs you, in its row: a run that waits, or the split it proposed, a
 * chat's runs too, as the server asks it, like "Split into 3 conversations?".
 */
export const orchestratorReason = (
  item: Pick<Ticket, 'runsWaiting' | 'lane' | 'splitProposed' | 'question'>,
) =>
  runsWaitingReason(item) ??
  (item.lane === 'split' || item.splitProposed ? item.question : undefined);

/** A run's title with where it is when that isn't this instance, like "Port the fixtures on Studio". */
export const runTitle = (run: { title: string; instance?: { name: string } }) =>
  `${run.title}${onInstance(run.instance)}`;

/** How many runs wait, for the stage bar, like "1 run needs you". */
export const runsNeedYou = ({ runsWaiting }: Pick<Ticket, 'runsWaiting'>) => {
  const count = runsWaiting?.length ?? 0;

  if (!count) return undefined;

  return count === 1 ? '1 run needs you' : `${count} runs need you`;
};

/** The split card's button: every line for a new split, or the ones a split under way adds. */
export const startLabel = (count: number, more: boolean, chat = false) => {
  if (chat) return count === 1 ? 'Start 1 run' : `Start ${count} runs`;

  if (more) return `Start ${count} more`;

  return count === 1 ? 'Start 1 conversation' : `Start ${count} conversations`;
};
