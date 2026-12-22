import { isChat } from '../chats/ticket';
import type { Ticket, TicketStatus } from '../chats/ticket';
import {
  ADD_RUN,
  onInstance,
  RUN_STATE_LABELS,
  runsWaitingReason,
  runWaitingWords,
} from './orchestration';
import type { Run } from './orchestration';

type RunState = Run['state'];

const RUN_STATUS = {
  working: { status: 'running', label: RUN_STATE_LABELS.working },
  waiting: { status: 'waiting', label: RUN_STATE_LABELS.waiting },
  'handed-back': { status: 'completed', label: RUN_STATE_LABELS['handed-back'] },
  stopped: { status: 'stopped', label: RUN_STATE_LABELS.stopped },
  failed: { status: 'blocked', label: RUN_STATE_LABELS.failed },
  moved: { status: 'stopped', label: RUN_STATE_LABELS.moved },
} as const satisfies Record<RunState, { status: TicketStatus; label: string }>;

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

const movedWords = ({ movedTo }: Pick<Run, 'movedTo'>) =>
  movedTo ? `Moved to ${movedTo.name}` : RUN_STATUS.moved.label;

export const runStatus = (
  run: Pick<Run, 'state' | 'waiting' | 'movedTo'>,
): { status: TicketStatus; label: string } => {
  if (run.state === 'moved') return { status: 'stopped', label: movedWords(run) };

  return run.state === 'waiting' && run.waiting
    ? { status: RUN_STATUS.waiting.status, label: sentence(runWaitingWords(run.waiting)) }
    : RUN_STATUS[run.state];
};

const stateWords = (run: Run) => {
  if (run.state === 'moved') return movedWords(run);

  if (run.state === 'working') return undefined;

  return run.state === 'waiting'
    ? runWaitingWords(run.waiting ?? 'question')
    : RUN_STATE_LABELS[run.state];
};

export type RunStops = { workflow: string; after: string };

export type RunWhere = { project?: string; place?: string };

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

export const runRowStatus = (run: Ticket): { status: TicketStatus; label?: string } => {
  const state = run.runOf?.state;

  // How it ended as a run says more than how its conversation went quiet.
  if (state === 'handed-back' || state === 'stopped' || state === 'failed') {
    return RUN_STATUS[state];
  }

  if (run.question) return { status: 'waiting', label: 'Asked you' };

  if (run.status === 'waiting' && isChat(run)) return { status: 'completed', label: 'Finished' };

  return { status: run.status };
};

export const runOfLabel = ({ runOf }: Pick<Ticket, 'runOf'>) =>
  runOf && `a run of ${runOf.summary}${runOf.instance ? ` on ${runOf.instance.name}` : ''}`;

export const canStopRun = ({ state }: Pick<Run, 'state'>) =>
  state === 'working' || state === 'waiting';

export const orchestratorReason = (
  item: Pick<Ticket, 'runsWaiting' | 'lane' | 'splitProposed' | 'question'>,
) =>
  runsWaitingReason(item) ??
  (item.lane === 'split' || item.splitProposed ? item.question : undefined);

export const runTitle = (run: { title: string; instance?: { name: string } }) =>
  `${run.title}${onInstance(run.instance)}`;

export const runsNeedYou = ({ runsWaiting }: Pick<Ticket, 'runsWaiting'>) => {
  const count = runsWaiting?.length ?? 0;

  if (!count) return undefined;

  return count === 1 ? '1 run needs you' : `${count} runs need you`;
};

export const startLabel = (count: number, more: boolean, chat = false) => {
  if (chat) return count === 1 ? 'Start 1 run' : `Start ${count} runs`;

  if (more) return `Start ${count} more`;

  return count === 1 ? 'Start 1 conversation' : `Start ${count} conversations`;
};

export const splitTitle = (more: boolean, chat: boolean) => {
  if (chat) return 'Start runs from this chat';

  return more ? 'More runs for this split' : 'Split into separate conversations';
};

export const CHAT_SPLIT_NOTE =
  'This chat stays a chat. Each run stops where its line says and reports back here.';

export const NO_LATER_STAGE = "It stopped after its workflow's last stage.";

export const withAddRun = (content: string) =>
  content.startsWith(ADD_RUN) ? content : `${ADD_RUN}${content}`;
