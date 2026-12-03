import type { COUNCIL_CHOICES, CouncilMember, CouncilPhase, CouncilRun } from './council';

type CouncilChoice = (typeof COUNCIL_CHOICES)[number];

type Role = CouncilMember['role'];

export const ROLE_HEADINGS: Record<Role, string> = {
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

const SETTLED: ReadonlySet<CouncilMember['state']> = new Set(['done', 'failed', 'stopped']);

const PHASE_OF: Record<Role, CouncilPhase> = {
  worker: 'workers',
  reviewer: 'reviewers',
  apply: 'apply',
};

const WAITS_FOR: Partial<Record<Role, string>> = {
  reviewer: 'wait for the workers',
  apply: 'wait for your pick',
};

export const roleLine = (run: Pick<CouncilRun, 'phase' | 'members'>, role: Role) => {
  const members = run.members.filter((member) => member.role === role);
  const started = members.some((member) => member.state !== 'waiting');

  if (!started && councilWorking(run)) {
    return run.phase === PHASE_OF[role] ? 'starting' : (WAITS_FOR[role] ?? 'starting');
  }

  const settled = members.filter((member) => SETTLED.has(member.state)).length;

  return `${settled} of ${members.length} done`;
};

const elapsedText = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

const count = (value: number | undefined, one: string) =>
  value === undefined ? undefined : `${value} ${value === 1 ? one : `${one}s`}`;

const tokens = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const memberMeta = (member: CouncilMember, now?: number) => {
  const end = member.endedAt ?? now;

  if (member.error) {
    return member.error;
  }

  const parts = [
    count(member.turns, 'turn'),
    count(member.tools, 'tool'),
    member.tokens === undefined ? undefined : `${tokens.format(member.tokens)} tokens`,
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
