import { typingTime } from '../motion/typed';

export const REQUEST = 'Split this: the API on mac-mini, the front-end on devbox, the docs here';
export const TYPE_AT = 0.3;
export const START_AT = TYPE_AT + typingTime(REQUEST) + 1.2;
const TRAVEL = 0.6;

export interface Line {
  title: string;
  model: string;
  instance: string;
  work: number;
}

export const LINES: readonly Line[] = [
  { title: 'API', model: 'GPT-6.2 Sol', instance: 'mac-mini', work: 2.2 },
  { title: 'Front-end', model: 'Claude Opus 5.6', instance: 'devbox', work: 2.6 },
  { title: 'Docs', model: 'Claude Opus 5.6', instance: 'This Mac', work: 2.4 },
];

const WORK_AT = START_AT + TRAVEL;

const doneAt = (line: Line) => WORK_AT + line.work;

const backAt = (line: Line) => doneAt(line) + TRAVEL;

export const COMBINE_AT = Math.max(...LINES.map(backAt)) + 0.4;
const VALIDATE_AT = COMBINE_AT + 1.8;
export const REVIEW_AT = VALIDATE_AT + 1.6;

interface Member {
  name: string;
  model: string;
  role: 'worker' | 'reviewer';
  work: number;
}

const COUNCIL: readonly Member[] = [
  { name: 'Worker 1', model: 'GPT-6.3 Astra', role: 'worker', work: 1.8 },
  { name: 'Worker 2', model: 'Claude Fable 5.2', role: 'worker', work: 2.3 },
  { name: 'Reviewer 1', model: 'Claude Opus 5.6', role: 'reviewer', work: 1.6 },
];

export const WORKERS = COUNCIL.filter((member) => member.role === 'worker');
export const REVIEWERS = COUNCIL.filter((member) => member.role === 'reviewer');

const WORKERS_AT = REVIEW_AT + 0.5;
const REVIEWERS_AT = WORKERS_AT + Math.max(...WORKERS.map((member) => member.work)) + 0.2;

export const REPORT_AT = REVIEWERS_AT + Math.max(...REVIEWERS.map((member) => member.work)) + 0.3;
export const REST = REPORT_AT + 1;
export const LOOP = Math.ceil(REST + 2);

export const progressAt = (line: Line, t: number) =>
  Math.min(1, Math.max(0, (t - WORK_AT) / line.work));

export type LineState = 'proposed' | 'working' | 'done' | 'back';

export const lineStateAt = (line: Line, t: number): LineState => {
  if (t < START_AT) return 'proposed';

  if (t >= backAt(line)) return 'back';

  return t >= doneAt(line) ? 'done' : 'working';
};

export const pulseAt = (line: Line, t: number) => {
  if (t >= START_AT && t < START_AT + TRAVEL) return (t - START_AT) / TRAVEL;

  const done = doneAt(line);

  if (t >= done && t < done + TRAVEL) return 1 - (t - done) / TRAVEL;

  return undefined;
};

export const STAGES = ['Split', 'Run', 'Combine', 'Validate', 'Review'] as const;

export type Stage = (typeof STAGES)[number];

export const stageAt = (t: number): Stage => {
  if (t >= REVIEW_AT) return 'Review';

  if (t >= VALIDATE_AT) return 'Validate';

  if (t >= COMBINE_AT) return 'Combine';

  return t >= START_AT ? 'Run' : 'Split';
};

type MemberState = 'Waiting' | 'Working' | 'Done';

const startsAt = (member: Member) => (member.role === 'worker' ? WORKERS_AT : REVIEWERS_AT);

const finishedShare = (member: Member, t: number) =>
  Math.min(1, Math.max(0, (t - startsAt(member)) / member.work));

export const memberStateAt = (member: Member, t: number): MemberState => {
  if (t < startsAt(member)) return 'Waiting';

  return t >= startsAt(member) + member.work ? 'Done' : 'Working';
};

const LINE_WORDS: Record<LineState, string> = {
  proposed: 'Waits for Start',
  working: 'Working',
  done: 'Done',
  back: 'Handed back',
};

export interface Seat {
  name: string;
  detail: string;
  status: string;
  written: number;
  pulse?: number;
}

export const seatsAt = (t: number): Seat[] => {
  if (t >= REVIEW_AT) {
    return COUNCIL.map((member) => ({
      name: member.name,
      detail: member.model,
      status: memberStateAt(member, t),
      written: finishedShare(member, t),
    }));
  }

  return LINES.map((line) => ({
    name: line.instance,
    detail: `${line.title}, ${line.model}`,
    status: LINE_WORDS[lineStateAt(line, t)],
    written: progressAt(line, t),
    pulse: pulseAt(line, t),
  }));
};

const TOLD: Record<Stage, string> = {
  Split: 'Three parts, each with its own branch, machine and model.',
  Run: 'All three at once. Their questions come back to this chat.',
  Combine: 'Stacks the three branches and settles any conflicts.',
  Validate: 'Runs your checks on the whole stack.',
  Review: 'Two models read it alone, a third checks what they found.',
};

export const toldAt = (t: number) =>
  t >= REPORT_AT ? 'No verified in-scope issues.' : TOLD[stageAt(t)];
