interface Step {
  at: number;
  line: string;
  close: 'left' | 'right';
}

const START: Step = { at: 0, line: 'Start with a chat', close: 'left' };

const STEPS: Step[] = [
  START,
  { at: 3.6, line: 'Drag the browser in beside it', close: 'right' },
  { at: 7.4, line: 'Click what looks wrong and say so', close: 'right' },
  { at: 12.4, line: 'Run the tests right there', close: 'right' },
];

export const PANES_REST = 11.5;

export const stepAt = (t: number) => STEPS.findLast((step) => t >= step.at) ?? START;
