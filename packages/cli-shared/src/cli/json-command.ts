import { text } from 'node:stream/consumers';

import * as z from 'zod/mini';

import { errorMessage } from '../error-message';

export const readJsonInput = async (inline?: string): Promise<unknown> => {
  const body = inline ?? (process.stdin.isTTY ? '' : await text(process.stdin));

  return body.trim() ? JSON.parse(body) : {};
};

export const commandError = (error: unknown) =>
  error instanceof z.core.$ZodError
    ? `Invalid input: ${error.issues.map((issue) => issue.path.join('.') || issue.message).join(', ')}`
    : errorMessage(error);

export const failExec = (error: unknown) => {
  process.stderr.write(`${commandError(error).replaceAll(/[\r\n]+/g, ' ')}\n`);

  return 2;
};
