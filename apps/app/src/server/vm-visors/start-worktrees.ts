import { getLogger } from '@logtape/logtape';
import type { NewChatInput } from '@visor/shared/chats/chats';

import type { MadeWorktree, MadeWorktrees } from './made-worktrees';

const logger = getLogger(['visor', 'vm-visors']);

export type WorktreeOptions = {
  made: MadeWorktrees;
  addWorktree: (project: string, input: NewChatInput) => Promise<MadeWorktree>;
  discardWorktree: (made: MadeWorktree) => Promise<void>;
};

export const createStartWorktrees = ({ made, addWorktree, discardWorktree }: WorktreeOptions) => {
  let adding: Promise<unknown> = Promise.resolve();

  const discard = async (worktree: MadeWorktree) => {
    try {
      await discardWorktree(worktree);
      await made.forget(worktree.path);
    } catch (error) {
      logger.warning('Couldn’t take away the unused worktree at {path}: {error}', {
        path: worktree.path,
        error,
      });
    }
  };

  return {
    // oxlint-disable-next-line visor/comments -- two chats starting together could otherwise pick the same free branch
    /** Makes worktrees one at a time, as each takes the next free branch. */
    add: (project: string, chat: NewChatInput, claim: (path: string) => void) => {
      const added = adding.then(async () => {
        const worktree = await addWorktree(project, chat);

        claim(worktree.path);
        await made.save(worktree);

        return worktree.path;
      });

      adding = added.catch(() => undefined);

      return added;
    },
    clearUnused: async (wanted: (path: string) => Promise<boolean>) => {
      for (const worktree of await made.all()) {
        if (!worktree.used && !(await wanted(worktree.path))) await discard(worktree);
      }
    },
  };
};

export type StartWorktrees = ReturnType<typeof createStartWorktrees>;
