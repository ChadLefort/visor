import { typingTime } from '../motion/typed';

export const REQUEST = 'Split this: the e2e tests on mac-mini, a load test on devbox, the fix here';
export const TYPE_AT = 0.3;
const START_AT = TYPE_AT + typingTime(REQUEST) + 1.2;
const TRAVEL = 0.6;

interface Line {
  title: string;
  model: string;
  instance: string;
  work: number;
  runs?: string;
  prints?: string;
}

const LINES: readonly Line[] = [
  {
    title: 'E2E tests',
    model: 'GPT-6.2 Sol',
    instance: 'mac-mini',
    work: 2.6,
    runs: 'bunx playwright test',
    prints: '640 passed (38.0m)',
  },
  {
    title: 'Load test',
    model: 'Claude Opus 5.6',
    instance: 'devbox',
    work: 2.4,
    runs: 'k6 run --stage 15s:10000 load.js',
    prints: '10000/10000 VUs',
  },
  { title: 'The fix', model: 'Claude Opus 5.6', instance: 'This Mac', work: 1.8 },
];

const WORK_AT = START_AT + TRAVEL;

const doneAt = (line: Line) => WORK_AT + line.work;

const backAt = (line: Line) => doneAt(line) + TRAVEL;

const COMBINE_AT = Math.max(...LINES.map(backAt)) + 0.4;
const VALIDATE_AT = COMBINE_AT + 1.8;
const REVIEW_AT = VALIDATE_AT + 1.6;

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

const WORKERS = COUNCIL.filter((member) => member.role === 'worker');
const REVIEWERS = COUNCIL.filter((member) => member.role === 'reviewer');

const WORKERS_AT = REVIEW_AT + 0.5;
const REVIEWERS_AT = WORKERS_AT + Math.max(...WORKERS.map((member) => member.work)) + 0.2;

const REPORT_AT = REVIEWERS_AT + Math.max(...REVIEWERS.map((member) => member.work)) + 0.3;
export const REST = REPORT_AT + 1;
export const LOOP = Math.ceil(REST + 2);

const progressAt = (line: Line, t: number) => Math.min(1, Math.max(0, (t - WORK_AT) / line.work));

type LineState = 'proposed' | 'working' | 'done' | 'back';

const lineStateAt = (line: Line, t: number): LineState => {
  if (t < START_AT) return 'proposed';

  if (t >= backAt(line)) return 'back';

  return t >= doneAt(line) ? 'done' : 'working';
};

const pulseAt = (line: Line, t: number) => {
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

const memberStateAt = (member: Member, t: number): MemberState => {
  if (t < startsAt(member)) return 'Waiting';

  return t >= startsAt(member) + member.work ? 'Done' : 'Working';
};

const LINE_WORDS: Record<LineState, string> = {
  proposed: 'Waits for Start',
  working: 'Working',
  done: 'Done',
  back: 'Handed back',
};

const wordsAt = (line: Line, t: number) => {
  const state = lineStateAt(line, t);
  const own = { working: line.runs, done: line.prints, proposed: undefined, back: undefined };

  return own[state] ?? LINE_WORDS[state];
};

export interface Seat {
  name: string;
  detail: string;
  status: string;
  busy: boolean;
  written: number;
  pulse?: number;
}

export const seatsAt = (t: number): Seat[] => {
  if (t >= REVIEW_AT) {
    return COUNCIL.map((member) => ({
      name: member.name,
      detail: member.model,
      status: memberStateAt(member, t),
      busy: memberStateAt(member, t) === 'Working',
      written: finishedShare(member, t),
    }));
  }

  return LINES.map((line) => ({
    name: line.instance,
    detail: `${line.title}, ${line.model}`,
    status: wordsAt(line, t),
    busy: lineStateAt(line, t) === 'working',
    written: progressAt(line, t),
    pulse: pulseAt(line, t),
  }));
};

const TOLD: Record<Stage, string> = {
  Split: 'The heavy parts go to other machines. This one stays free.',
  Run: 'All three at once. Their questions come back to this chat.',
  Combine: 'Stacks the three branches and settles any conflicts.',
  Validate: 'Runs your checks on the whole stack.',
  Review: 'Two models read it alone, a third checks what they found.',
};

export const toldAt = (t: number) =>
  t >= REPORT_AT ? 'No verified in-scope issues.' : TOLD[stageAt(t)];
