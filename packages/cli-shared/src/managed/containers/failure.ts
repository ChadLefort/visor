import { writeFile } from 'node:fs/promises';

import { ManagedError } from '../provider';
import { ContainerFailure, redact } from './run';

const TAIL_LINES = 40;
const LAST_OUTPUT = '\nLast output:\n';
const FULL_OUTPUT = 'Full output: ';

/**
 * A container command's failure as the CLI reports it: its message, the end of its output, and the
 * log that holds all of it. Any other error stays as it is.
 */
export const reportFailure = async (log: string, error: unknown) => {
  if (!(error instanceof ContainerFailure)) return error;

  // Without the log, the tail below is all there is, and the message doesn't point at a missing file.
  const saved = await writeFile(log, error.output, { mode: 0o600 }).then(
    () => true,
    () => false,
  );

  const tail = error.output.trim().split('\n').slice(-TAIL_LINES).join('\n').slice(-4000);

  return new ManagedError(
    [error.message, tail && `${LAST_OUTPUT.trimStart()}${tail}`, saved && `${FULL_OUTPUT}${log}`]
      .filter(Boolean)
      .join('\n'),
  );
};

export type Failure = { message: string; tail: string[]; log?: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A failure `reportFailure` wrote, read back into its message, output tail and log. */
export const splitFailure = (error: unknown): Failure => {
  const text = redact(message(error)).trim();
  const lines = text.split('\n');
  const log = lines.at(-1)?.startsWith(FULL_OUTPUT) ? lines.pop()?.slice(FULL_OUTPUT.length) : '';
  const [head = '', tail = ''] = lines.join('\n').split(LAST_OUTPUT);

  return { message: head, tail: tail ? tail.split('\n') : [], ...(log ? { log } : {}) };
};
