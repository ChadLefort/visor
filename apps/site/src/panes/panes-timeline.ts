import type { Screen } from '../pictures/app-shots';

interface Step {
  at: number;
  screen: Screen;
  line: string;
  alt: string;
}

const START: Step = {
  at: 0,
  screen: 'chat',
  line: 'Start with a chat',
  alt: 'A chat on its own in Visor',
};

const STEPS: Step[] = [
  START,
  {
    at: 3.6,
    screen: 'split',
    line: 'Drag the browser in beside it',
    alt: 'The same chat with the browser beside it',
  },
  {
    at: 7.4,
    screen: 'pick',
    line: 'Put a terminal under that, then click what looks wrong and say so',
    alt: 'A chat, a browser and a terminal side by side, with a part of the page picked',
  },
  {
    at: 12.4,
    screen: 'code',
    line: 'Or open the code and change it yourself',
    alt: "Visor's editor with a file tree and a terminal",
  },
];

export const PANES_LOOP = 17;
export const PANES_REST = 11.5;

export const stepAt = (t: number) => STEPS.findLast((step) => t >= step.at) ?? START;
