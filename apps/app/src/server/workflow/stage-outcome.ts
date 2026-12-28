import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

type Finish = { outcome?: 'completed' | 'blocked'; blockers?: readonly unknown[] };

export const stageOutcome = ({ outcome, blockers }: Finish) =>
  outcome ?? (blockers?.length ? 'blocked' : 'completed');

export const withStageOutcome = (name: string, args: Record<string, unknown>) => {
  if (name !== TOOL_NAMES.stage || args.action !== 'finish' || args.outcome) return args;

  const blockers = Array.isArray(args.blockers) ? args.blockers : [];

  return { ...args, outcome: stageOutcome({ blockers }) };
};
