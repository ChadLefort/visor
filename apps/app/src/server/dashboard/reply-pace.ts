import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'stream', 'reply']);

/** How one reply's text reached one conversation stream, numbers only. */
export type ReplyPace = {
  /** How many times the live text grew. */
  grew: number;
  /** From the first text to the last. */
  spanMs: number;
  chars: number;
  largestStepChars: number;
  /** Snapshots the stream sent with a change to the text. */
  snapshots: number;
};

const logPace = (pace: ReplyPace) =>
  logger.debug(
    'Reply text grew {grew} times over {spanMs} ms to {chars} chars, largest step {largestStepChars} chars, in {snapshots} snapshots.',
    { ...pace },
  );

/**
 * Follows the replies one conversation stream carries, as their live text grows and as the
 * stream reads it, and reports each once it ends: whether the page got the text in many small
 * steps or a few big ones, and where it was batched.
 */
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
    /** The live text's length after a change to the conversation's live state. */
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
    /** The text's length in a snapshot the stream read, which it sends when it changed. */
    read: (next: number) => {
      if (pace && next > 0 && next !== read) pace.snapshots++;

      read = next;
    },
    end,
  };
};
