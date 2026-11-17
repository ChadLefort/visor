import { typingTime } from '../motion/typed';

export const REQUEST = 'Split this: the API on mac-mini, the page on devbox, the docs here';
export const TYPE_AT = 0.4;
/** The split card comes up once the request is sent, and stays long enough to read its lines. */
export const CARD_AT = TYPE_AT + typingTime(REQUEST) + 0.5;
export const START_AT = CARD_AT + 2.6;
export const TRAVEL = 0.7;

export interface Line {
  title: string;
  model: string;
  /** The instance it runs on, as the card names it. */
  instance: string;
  /** The machine card it goes to down a wire; none for a line that stays on this Mac. */
  wire?: 'left' | 'right';
  /** Seconds of work once it arrives. */
  work: number;
}

export const LINES: readonly Line[] = [
  { title: 'API', model: 'GPT-6.1 Sol', instance: 'mac-mini', wire: 'left', work: 2.6 },
  { title: 'Page', model: 'Claude Sonnet 5.5', instance: 'devbox', wire: 'right', work: 3.2 },
  { title: 'Docs', model: 'Claude Opus 5.5', instance: 'This instance', work: 3 },
];

/** When a line's work starts: at Start here, or once the message has gone down the wire. */
const startOf = (line: Line) => START_AT + (line.wire ? TRAVEL : 0);

/** When a line's work is done on its machine. */
export const doneAt = (line: Line) => startOf(line) + line.work;

/** When a line's report is back in the conversation. */
export const backAt = (line: Line) => doneAt(line) + (line.wire ? TRAVEL : 0);

export const COMBINE_AT = Math.max(...LINES.map(backAt)) + 0.5;
export const COMBINED_AT = COMBINE_AT + 1.2;
export const LOOP = 16;
/** The finished moment, held with reduced motion. */
export const REST = COMBINED_AT + 1;

/** How much of a line's work is done at second `t`, from 0 to 1. */
export const progressAt = (line: Line, t: number) =>
  Math.min(1, Math.max(0, (t - startOf(line)) / line.work));

export type LineState = 'proposed' | 'working' | 'done' | 'back';

/** Where a line is: on the card, working, done on its machine, or reported back here. */
export const lineStateAt = (line: Line, t: number): LineState => {
  if (t < START_AT) return 'proposed';
  if (t >= backAt(line)) return 'back';

  return t >= doneAt(line) ? 'done' : 'working';
};

/**
 * Where the pulse on a line's wire is at second `t`: 0 at the MacBook, 1 at the machine. It goes
 * out at Start and comes back with the report; undefined while nothing is travelling.
 */
export const pulseAt = (line: Line, t: number) => {
  if (!line.wire) return undefined;
  if (t >= START_AT && t < START_AT + TRAVEL) return (t - START_AT) / TRAVEL;

  const done = doneAt(line);

  if (t >= done && t < done + TRAVEL) return 1 - (t - done) / TRAVEL;

  return undefined;
};

export type Stage = 'Split' | 'Run' | 'Combine';

/** The orchestrator's stage in its split lane at second `t`. */
export const stageAt = (t: number): Stage =>
  t >= COMBINE_AT ? 'Combine' : t >= START_AT ? 'Run' : 'Split';
