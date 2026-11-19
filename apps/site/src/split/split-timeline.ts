import { typingTime } from '../motion/typed';

export const REQUEST = 'Split this: the API on mac-mini, the front-end on devbox, the docs here';
export const TYPE_AT = 0.3;
/** The split card comes up once the request is sent, and stays long enough to read its lines. */
export const CARD_AT = TYPE_AT + typingTime(REQUEST) + 0.3;
export const START_AT = CARD_AT + 2;
export const TRAVEL = 0.6;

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
  { title: 'API', model: 'GPT-6.1 Sol', instance: 'mac-mini', wire: 'left', work: 2.2 },
  { title: 'Front-end', model: 'Claude Opus 5.5', instance: 'devbox', wire: 'right', work: 2.6 },
  { title: 'Docs', model: 'Claude Opus 5.5', instance: 'This instance', work: 2.4 },
];

/** When a line's work starts: at Start here, or once the message has gone down the wire. */
const startOf = (line: Line) => START_AT + (line.wire ? TRAVEL : 0);

/** When a line's work is done on its machine. */
export const doneAt = (line: Line) => startOf(line) + line.work;

/** When a line's report is back in the conversation. */
export const backAt = (line: Line) => doneAt(line) + (line.wire ? TRAVEL : 0);

export const COMBINE_AT = Math.max(...LINES.map(backAt)) + 0.4;
export const COMBINED_AT = COMBINE_AT + 1;
const VALIDATE_AT = COMBINED_AT + 0.8;
/** The Review stage names a council, which Auto starts by itself. */
export const REVIEW_AT = VALIDATE_AT + 0.8;

export interface Member {
  name: string;
  model: string;
  /** Workers start together, reviewers once every worker is done. */
  role: 'worker' | 'reviewer';
  work: number;
}

/** The council's lineup, workers first, as its panel lists it. */
export const COUNCIL: readonly Member[] = [
  { name: 'Worker 1', model: 'GPT-6.0 Astra', role: 'worker', work: 1.8 },
  { name: 'Worker 2', model: 'Claude Fable 5.2', role: 'worker', work: 2.3 },
  { name: 'Reviewer 1', model: 'Claude Opus 5.5', role: 'reviewer', work: 1.6 },
];

export const WORKERS = COUNCIL.filter((member) => member.role === 'worker');
export const REVIEWERS = COUNCIL.filter((member) => member.role === 'reviewer');

const WORKERS_AT = REVIEW_AT + 0.5;
const REVIEWERS_AT = WORKERS_AT + Math.max(...WORKERS.map((member) => member.work)) + 0.2;

export const REPORT_AT = REVIEWERS_AT + Math.max(...REVIEWERS.map((member) => member.work)) + 0.3;
/** The finished moment, held with reduced motion. */
export const REST = REPORT_AT + 1;
/** Held at least two seconds before the loop starts again, on a whole second. */
export const LOOP = Math.ceil(REST + 2);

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

export const STAGES = ['Split', 'Run', 'Combine', 'Validate', 'Review'] as const;

export type Stage = (typeof STAGES)[number];

/** The orchestrator's stage at second `t`: its split lane, then the rest of its workflow. */
export const stageAt = (t: number): Stage => {
  if (t >= REVIEW_AT) return 'Review';
  if (t >= VALIDATE_AT) return 'Validate';
  if (t >= COMBINE_AT) return 'Combine';

  return t >= START_AT ? 'Run' : 'Split';
};

export type MemberState = 'Waiting' | 'Working' | 'Done';

export const memberStateAt = (member: Member, t: number): MemberState => {
  const start = member.role === 'worker' ? WORKERS_AT : REVIEWERS_AT;

  if (t < start) return 'Waiting';

  return t >= start + member.work ? 'Done' : 'Working';
};
