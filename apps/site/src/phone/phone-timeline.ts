import { typingTime } from '../motion/typed';

export const ANSWER = 'Teal, like the rest';
export const PHONE_LOOP = 9;
const TYPE_AT = 1;
const SENT_AT = TYPE_AT + typingTime(ANSWER) + 0.5;
const WORKING_AT = SENT_AT + 0.7;
const DONE_AT = WORKING_AT + 1.6;
export const PHONE_REST = DONE_AT + 0.5;

export const phoneAt = (t: number) => ({
  typing: t >= TYPE_AT && t < SENT_AT ? t - TYPE_AT : undefined,
  sent: t >= SENT_AT,
  working: t >= WORKING_AT,
  done: t >= DONE_AT,
});
