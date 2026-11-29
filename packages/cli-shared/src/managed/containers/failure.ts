import { writeFile } from 'node:fs/promises';

import { errorMessage } from '@visor/cli-shared/utils/error-message';

import { ManagedError } from '../provider';
import { ContainerFailure, redact } from './run';

const TAIL_LINES = 40;
const LAST_OUTPUT = '\nLast output:\n';
const FULL_OUTPUT = 'Full output: ';

export const reportFailure = async (log: string, error: unknown) => {
  if (!(error instanceof ContainerFailure)) return error;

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

export const splitFailure = (error: unknown): Failure => {
  const text = redact(errorMessage(error)).trim();
  const lines = text.split('\n');
  const log = lines.at(-1)?.startsWith(FULL_OUTPUT) ? lines.pop()?.slice(FULL_OUTPUT.length) : '';
  const [head = '', tail = ''] = lines.join('\n').split(LAST_OUTPUT);

  return { message: head, tail: tail ? tail.split('\n') : [], ...(log ? { log } : {}) };
};
