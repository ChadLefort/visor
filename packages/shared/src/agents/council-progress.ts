import { formatTokens } from '../models/usage-labels';
import { elapsedText } from '../time/display-time';
import type {
  COUNCIL_CHOICES,
  CouncilMember,
  CouncilMode,
  CouncilPhase,
  CouncilRun,
} from './council';

type CouncilChoice = (typeof COUNCIL_CHOICES)[number];

export type CouncilRole = CouncilMember['role'];

export const MODE_LABELS: Record<CouncilMode, string> = {
  review: 'Review only',
  changes: 'Makes changes',
};

export const ROLE_HEADINGS: Record<CouncilRole, string> = {
  worker: 'Workers',
  reviewer: 'Reviewers',
  apply: 'Apply',
};

export const STATE_WORDS: Record<CouncilMember['state'], string> = {
  waiting: 'Waiting',
  running: 'Working',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

export const CHOICE_LABELS: Record<CouncilChoice, string> = {
  plan: "The reviewers' plan",
  worker: 'One worker as it is',
  none: 'None of them',
};

const WORKING: ReadonlySet<CouncilPhase> = new Set(['workers', 'reviewers', 'decide', 'apply']);

export const councilWorking = (run: Pick<CouncilRun, 'phase'>) => WORKING.has(run.phase);

export const councilRoles = (
  run: Pick<CouncilRun, 'mode' | 'phase' | 'members'>,
): readonly CouncilRole[] => {
  const applies =
    run.mode === 'changes' &&
    (councilWorking(run) || run.members.some(({ role }) => role === 'apply'));

  return applies ? ['worker', 'reviewer', 'apply'] : ['worker', 'reviewer'];
};

const PHASE_WORDS: Partial<Record<CouncilPhase, string>> = {
  done: 'done',
  failed: 'failed',
  stopped: 'stopped',
};

export const phaseWords = (run: Pick<CouncilRun, 'phase'>) => PHASE_WORDS[run.phase];

export const changedWorkers = (run: Pick<CouncilRun, 'members'>) =>
  run.members.filter((member) => member.role === 'worker' && Boolean(member.diff?.files));

const SETTLED: ReadonlySet<CouncilMember['state']> = new Set(['done', 'failed', 'stopped']);

const PHASE_OF: Record<CouncilRole, CouncilPhase> = {
  worker: 'workers',
  reviewer: 'reviewers',
  apply: 'apply',
};

const WAITS_FOR: Partial<Record<CouncilRole, string>> = {
  reviewer: 'wait for the workers',
  apply: 'wait for your pick',
};

export const roleLine = (run: Pick<CouncilRun, 'phase' | 'members'>, role: CouncilRole) => {
  const members = run.members.filter((member) => member.role === role);
  const started = members.some((member) => member.state !== 'waiting');

  if (!started && councilWorking(run)) {
    return run.phase === PHASE_OF[role] ? 'starting' : (WAITS_FOR[role] ?? 'starting');
  }

  const settled = members.filter((member) => SETTLED.has(member.state)).length;

  return `${settled} of ${members.length} done`;
};

const count = (value: number | undefined, one: string) =>
  value === undefined ? undefined : `${value} ${value === 1 ? one : `${one}s`}`;

export const memberMeta = (member: CouncilMember, now?: number) => {
  const end = member.endedAt ?? now;

  if (member.error) {
    return member.error;
  }

  const parts = [
    count(member.turns, 'turn'),
    count(member.tools, 'tool'),
    member.tokens === undefined ? undefined : `${formatTokens(member.tokens)} tokens`,
    member.startedAt === undefined || end === undefined
      ? undefined
      : elapsedText(end - member.startedAt),
  ];

  return parts.filter(Boolean).join(' · ');
};

export const landedWords = (run: Pick<CouncilRun, 'decision'>, branch: string) => {
  const { decision } = run;

  if (!decision || decision.state === 'failed') {
    return undefined;
  }

  const what =
    decision.choice === 'plan' ? "The reviewers' plan" : `Worker ${decision.worker}'s changes`;

  if (decision.choice === 'none') {
    return decision.state === 'done' ? 'Nothing was applied.' : undefined;
  }

  return decision.state === 'done'
    ? `${what} landed on ${branch}, uncommitted.`
    : `${what} ${decision.choice === 'plan' ? 'is' : 'are'} being applied to ${branch}.`;
};
