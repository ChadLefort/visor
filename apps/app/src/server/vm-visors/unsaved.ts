import * as z from 'zod/mini';

import { answerOf } from './answers';
import type { Guest } from './guest';

const ChangesSchema = z.array(z.object({ path: z.string() }));

const StatusSchema = z.object({
  branch: z.optional(z.nullable(z.string())),
  staged: ChangesSchema,
  unstaged: ChangesSchema,
});

export const statusIn = async (guest: Guest, folder: string) => {
  const { branch, staged, unstaged } = z.parse(
    StatusSchema,
    await answerOf(await guest.request(`/api/git/status?${new URLSearchParams({ folder })}`)),
  );

  return { branch, changed: new Set([...staged, ...unstaged].map(({ path }) => path)).size };
};

export const uncommitted = (files: number) =>
  `${files === 1 ? '1 changed file isn’t' : `${files} changed files aren’t`} committed. Commit or discard ${files === 1 ? 'it' : 'them'} first.`;
