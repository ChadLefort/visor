import type {
  CouncilMember,
  CouncilMode,
  CouncilPhase,
  CouncilRun,
} from '@visor/shared/agents/council';

export type Role = CouncilMember['role'];

export const MODE_LABELS: Record<CouncilMode, string> = {
  review: 'Review only',
  changes: 'Makes changes',
};

const PHASE_WORDS: Partial<Record<CouncilPhase, string>> = {
  done: 'done',
  failed: 'failed',
  stopped: 'stopped',
};

export const phaseWords = (run: Pick<CouncilRun, 'phase'>) => PHASE_WORDS[run.phase];

export const changedWorkers = (run: Pick<CouncilRun, 'members'>) =>
  run.members.filter((member) => member.role === 'worker' && Boolean(member.diff?.files));
