import type { Screen } from '../pictures/app-shots';

type Handset = 'needs' | 'talk' | 'diff';

interface Step {
  at: number;
  handset: Handset;
  line: string;
  talk: Extract<Screen, 'question' | 'answer'>;
}

const START: Step = {
  at: 0,
  handset: 'needs',
  line: 'It buzzes when an agent needs you',
  talk: 'question',
};

const STEPS: Step[] = [
  START,
  { at: 3.8, handset: 'talk', line: 'Answer from wherever you are', talk: 'question' },
  { at: 6.4, handset: 'talk', line: 'Answer from wherever you are', talk: 'answer' },
  { at: 9.6, handset: 'diff', line: 'Read what it changed before you merge', talk: 'answer' },
];

export const PHONE_LOOP = 13.6;
export const PHONE_REST = 8;

export const phoneAt = (t: number) => {
  const step = STEPS.findLast(({ at }) => t >= at) ?? START;
  const said = STEPS.find(({ line }) => line === step.line) ?? START;

  return { ...step, elapsed: t - said.at };
};
