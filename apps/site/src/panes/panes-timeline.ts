import { typingTime } from '../motion/typed';

const STEPS = [
  { step: 'one', at: 0, line: 'Start with a chat' },
  { step: 'drag', at: 1.8, line: 'Drag another one in' },
  { step: 'split', at: 3.6, line: 'Drag another one in' },
  { step: 'browser', at: 5.4, line: 'Put the browser beside them' },
  { step: 'pick', at: 7.8, line: 'Click what looks wrong' },
  { step: 'tab', at: 11, line: 'Give the next task its own tab' },
] as const;

export type PanesStep = (typeof STEPS)[number]['step'];

export const PANES_LOOP = 14.5;
export const PANES_REST = 10.8;

export const panesStepAt = (t: number) => STEPS.findLast((step) => t >= step.at) ?? STEPS[0];

export const lineAt = (t: number) => {
  const { line } = panesStepAt(t);
  const since = STEPS.find((step) => step.line === line)?.at ?? 0;

  return { line, elapsed: t - since, typed: t - since >= typingTime(line) };
};
