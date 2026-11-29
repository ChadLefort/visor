import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'stream', 'reply']);

export type ReplyPace = {
  grew: number;
  spanMs: number;
  chars: number;
  largestStepChars: number;
  snapshots: number;
};

const logPace = (pace: ReplyPace) =>
  logger.debug(
    'Reply text grew {grew} times over {spanMs} ms to {chars} chars, largest step {largestStepChars} chars, in {snapshots} snapshots.',
    { ...pace },
  );

export const followReplyPace = (
  now = () => performance.now(),
  report: (pace: ReplyPace) => void = logPace,
) => {
  let reply: { first: number; last: number } | undefined;
  let pace: ReplyPace | undefined;
  let length = 0;
  let read = 0;

  const end = () => {
    if (reply && pace) report({ ...pace, spanMs: Math.round(reply.last - reply.first) });

    reply = undefined;
    pace = undefined;
  };

  return {
    live: (next: number) => {
      // Shorter is a new reply, or none.
      if (next < length) {
        end();
        length = 0;
      }

      if (next > length) {
        const at = now();

        reply ??= { first: at, last: at };
        reply.last = at;
        pace ??= { grew: 0, spanMs: 0, chars: 0, largestStepChars: 0, snapshots: 0 };
        pace.grew++;
        pace.chars = next;
        pace.largestStepChars = Math.max(pace.largestStepChars, next - length);
      }

      length = next;
    },
    read: (next: number) => {
      if (pace && next > 0 && next !== read) pace.snapshots++;

      read = next;
    },
    end,
  };
};
