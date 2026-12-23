import * as z from 'zod/mini';

import { vmWorktreesPath } from './paths';
import { readSaved, writeSaved } from './saved';

const MadeWorktreeSchema = z.object({
  path: z.string(),
  project: z.string(),
  branch: z.string(),
  used: z._default(z.boolean(), false),
});

export type MadeWorktree = z.infer<typeof MadeWorktreeSchema>;

export const createMadeWorktrees = (profile: string) => {
  const file = vmWorktreesPath(profile);

  let current = readSaved(file, MadeWorktreeSchema).then((saved) => saved.map(([, made]) => made));

  const change = async (next: (made: MadeWorktree[]) => MadeWorktree[]) => {
    const before = current;

    const changing = before.then(async (made) => {
      const changed = next(made);

      await writeSaved(file, changed);

      return changed;
    });

    current = changing.catch(() => before);
    await changing;
  };

  const without = (made: MadeWorktree[], path: string) => made.filter((each) => each.path !== path);

  return {
    all: () => current,
    save: (worktree: MadeWorktree) => change((made) => [...without(made, worktree.path), worktree]),
    use: async (path: string) => {
      if (!(await current).some((each) => each.path === path && !each.used)) return;

      await change((made) =>
        made.map((each) => (each.path === path ? { ...each, used: true } : each)),
      );
    },
    forget: (path: string) => change((made) => without(made, path)),
  };
};

export type MadeWorktrees = ReturnType<typeof createMadeWorktrees>;
