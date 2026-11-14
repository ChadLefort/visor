import { typingTime } from '../motion/typed';

export const PROMPT = '@mac-mini @sol:xhigh run the migration audit';
export const TYPE_AT = 0.4;
export const SENT_AT = TYPE_AT + typingTime(PROMPT) + 0.4;
export const TRAVEL = 0.7;
export const WORK = 2.4;
export const DONE_AT = SENT_AT + TRAVEL + WORK;
export const LOOP = 10;

/**
 * Where the pulse on the wire is at second `t`: 0 at the MacBook, 1 at the mac-mini. It goes out with
 * the message and comes back with the report; undefined while nothing is travelling.
 */
export const pulseAt = (t: number) => {
  if (t >= SENT_AT && t < SENT_AT + TRAVEL) return (t - SENT_AT) / TRAVEL;
  if (t >= DONE_AT && t < DONE_AT + TRAVEL) return 1 - (t - DONE_AT) / TRAVEL;

  return undefined;
};
