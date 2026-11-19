import type { CouncilMember, CouncilMode, CouncilPhase, CouncilRun } from '@visor/shared/council';

import { formatTokens } from '@/web/runs/session-usage-format';

export type Role = CouncilMember['role'];

/** What a council's mode means for the owner, on its card and in Settings. */
export const MODE_LABELS: Record<CouncilMode, string> = {
  review: 'Review only',
  changes: 'Makes changes',
};

/** A role's heading in the Council panel and on the lineup card. */
export const ROLE_HEADINGS: Record<Role, string> = {
  worker: 'Workers',
  reviewer: 'Reviewers',
  apply: 'Apply',
};

/** How a member stands, in words, as its icon's label and the comparison's last row say it. */
export const STATE_WORDS: Record<CouncilMember['state'], string> = {
  waiting: 'Waiting',
  running: 'Working',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

const WORKING: readonly CouncilPhase[] = ['workers', 'reviewers', 'decide', 'apply'];

/** Whether the run still has members at work, or waits on the owner's pick. */
export const councilWorking = (run: Pick<CouncilRun, 'phase'>) => WORKING.includes(run.phase);

const SETTLED: readonly CouncilMember['state'][] = ['done', 'failed', 'stopped'];

const PHASE_OF: Record<Role, CouncilPhase> = {
  worker: 'workers',
  reviewer: 'reviewers',
  apply: 'apply',
};

// Workers start first, so only the later roles wait on another.
const WAITS_FOR: Partial<Record<Role, string>> = {
  reviewer: 'wait for the workers',
  apply: 'wait for your pick',
};

/** One role's count line: how many settled, or what it waits for before it starts. */
export const roleLine = (run: CouncilRun, role: Role) => {
  const members = run.members.filter((member) => member.role === role);
  const started = members.some((member) => member.state !== 'waiting');

  if (!started && councilWorking(run))
    return run.phase === PHASE_OF[role] ? 'starting' : (WAITS_FOR[role] ?? 'starting');

  const settled = members.filter((member) => SETTLED.includes(member.state)).length;

  return `${settled} of ${members.length} done`;
};

const elapsedText = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

const count = (value: number | undefined, one: string) =>
  value === undefined ? undefined : `${value} ${value === 1 ? one : `${one}s`}`;

/**
 * A member's line under its title: its error, or turns, tools, tokens and how long it took, up to
 * `now` while it still works.
 */
export const memberMeta = (member: CouncilMember, now?: number) => {
  const end = member.endedAt ?? now;

  if (member.error) return member.error;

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

const PHASE_WORDS: Partial<Record<CouncilPhase, string>> = {
  done: 'done',
  failed: 'failed',
  stopped: 'stopped',
};

/** What the panel's heading says after the council's name, once there's nothing left to do. */
export const phaseWords = (run: Pick<CouncilRun, 'phase'>) => PHASE_WORDS[run.phase];

/** The workers that changed something, which the owner can apply as they are. */
export const changedWorkers = (run: Pick<CouncilRun, 'members'>) =>
  run.members.filter((member) => member.role === 'worker' && Boolean(member.diff?.files));

/** What a council that made changes landed, or is landing, on `branch`; nothing before a pick. */
export const landedWords = (run: Pick<CouncilRun, 'decision' | 'phase'>, branch: string) => {
  const { decision } = run;

  if (!decision || decision.state === 'failed') return undefined;

  const what =
    decision.choice === 'plan' ? "The reviewers' plan" : `Worker ${decision.worker}'s changes`;

  if (decision.choice === 'none')
    return decision.state === 'done' ? 'Nothing was applied.' : undefined;

  return decision.state === 'done'
    ? `${what} landed on ${branch}, uncommitted.`
    : `${what} ${decision.choice === 'plan' ? 'is' : 'are'} being applied to ${branch}.`;
};
