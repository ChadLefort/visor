import { typingTime } from '../motion/typed';

export const TASK = 'Upgrade React and fix what breaks';
export const TYPE_AT = 0.3;
export const PICK_AT = TYPE_AT + typingTime(TASK) + 0.3;
export const PICKED_AT = PICK_AT + 0.9;
const READY_AT = PICKED_AT + 2.4;

const SETUP = [
  { at: PICKED_AT + 0.3, line: 'Making the VM' },
  { at: PICKED_AT + 1.3, line: 'Installing packages' },
];

const WORK = [
  { after: 0, run: 'bun add react@latest', result: 'installed' },
  { after: 0.8, run: 'bun test', result: '3 failed', failed: true },
  { after: 1.7, run: 'edit src/board.tsx', result: '+14 -9' },
  { after: 2.5, run: 'bun test', result: '42 passed' },
  { after: 3.3, run: 'git commit', result: '3 commits' },
];

const WORKED_AT = READY_AT + 3.3;

export const ASK_AT = WORKED_AT + 0.6;
export const BACK_AT = ASK_AT + 1.1;
export const VMS_REST = BACK_AT + 0.6;
export const VMS_LOOP = Math.ceil(BACK_AT + 3);

export const vmAt = (t: number) => ({
  setup: t < READY_AT ? SETUP.findLast(({ at }) => t >= at)?.line : undefined,
  work: WORK.filter(({ after }) => t >= READY_AT + after),
  back: t >= BACK_AT,
});
