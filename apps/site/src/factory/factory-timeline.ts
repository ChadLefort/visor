export const STAGES = [
  'Research',
  'Branch',
  'Reproduce',
  'Implement',
  'Validate',
  'Review',
  'Publish',
  'Babysit',
] as const;

export type StageState = 'waiting' | 'running' | 'approval' | 'skipped' | 'blocked' | 'done';

/**
 * How much slower than the video the run plays, so each caption types out at the site's pace and
 * stays a moment before the next. Every time below is in the video's seconds, scaled by this.
 */
export const PACE = 1.6;
const at = (seconds: number) => seconds * PACE;

export const FACTORY_LOOP = at(15);

const CHANGES: (readonly [number, StageState])[][] = [
  [
    [at(0.3), 'running'],
    [at(1.2), 'done'],
  ],
  [
    [at(1.4), 'approval'],
    [at(3.0), 'running'],
    [at(3.8), 'done'],
  ],
  [[at(3.9), 'skipped']],
  [
    [at(4.0), 'running'],
    [at(5.2), 'done'],
  ],
  [
    [at(5.2), 'running'],
    [at(6.2), 'done'],
  ],
  [
    [at(6.2), 'running'],
    [at(6.9), 'blocked'],
    [at(9.0), 'running'],
    [at(9.8), 'done'],
  ],
  [
    [at(9.8), 'running'],
    [at(10.8), 'done'],
  ],
  [
    [at(10.8), 'running'],
    [at(11.8), 'done'],
  ],
];

export const AUTO_AT = at(2.6);
export const ASKED_AT = at(7.0);
export const ANSWERED_AT = at(8.2);
export const FINISHED_AT = at(12.0);

export const stageStates = (t: number) =>
  CHANGES.map((changes) => changes.filter(([when]) => t >= when).at(-1)?.[1] ?? 'waiting');

const INITIAL_CAPTION: [number, string] = [at(0), 'Eight stages per ticket'];

export const CAPTION_LINES: [number, string][] = [
  INITIAL_CAPTION,
  [at(1.4), 'Manual waits for your approval'],
  [AUTO_AT, 'Or let it run on Auto'],
  [at(4.0), 'Auto keeps going until Visor needs you'],
  [ASKED_AT, 'Blocked means "talk to me"'],
  [at(9.0), 'Your answer, then on to a pull request'],
];

export const factoryCaption = (t: number) => {
  const [start, text] = CAPTION_LINES.filter(([when]) => t >= when).at(-1) ?? INITIAL_CAPTION;

  return { start, text };
};

export const currentStage = (states: StageState[]) => {
  const index = states.findIndex((state) => state !== 'done' && state !== 'skipped');

  return index < 0 ? states.length - 1 : index;
};
