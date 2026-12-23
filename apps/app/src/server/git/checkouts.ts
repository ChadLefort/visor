import { realpath } from 'node:fs/promises';

import type { NewChatInput } from '@visor/shared/chats/chats';
import type { GitTarget } from '@visor/shared/git/git';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { RequestError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { moveToTrash } from '~/server/trash/trash';
import { workCheckout } from '~/server/workspaces/diff';

import type { GitAvatars } from './avatars';
import type { CommitMessageComplete } from './commit-message';
import type { GitDependencies } from './service';

type GitSources = {
  code: { allowed: (directory: string) => Promise<boolean> };
  conversations: {
    checkout: (key: string) => Promise<string | undefined>;
    message: (
      key: string,
      content: string,
      whenBusy: 'followUp',
      requestId: string,
    ) => Promise<unknown>;
  };
  chats: { createChat: (input: NewChatInput, owner: OwnerPrincipal) => Promise<{ key: string }> };
  dashboardConversations: () => Promise<Pick<Dashboard, 'tickets' | 'chats'>>;
  complete: CommitMessageComplete;
};

const canonical = (path: string) => realpath(path).catch(() => path);

export const gitDependencies = (
  sources: GitSources,
  passes: string,
  avatars: GitAvatars,
  trash = moveToTrash,
): GitDependencies => ({
  checkoutOf: async (target: GitTarget) => {
    if ('key' in target) {
      const path = await sources.conversations.checkout(target.key);

      if (!path) {
        throw new RequestError('invalid-request', 'This conversation has no checkout yet.');
      }

      return { path, key: target.key };
    }

    if (!(await sources.code.allowed(target.folder))) {
      throw new RequestError('invalid-request', 'Choose a project, repository or worktree.');
    }

    return { path: target.folder };
  },
  agentsIn: async (checkout) => {
    const wanted = await canonical(checkout);

    const running = conversationsOf(await sources.dashboardConversations()).filter(
      (item) => item.status === 'running',
    );

    const keys: string[] = [];

    for (const item of running) {
      const path = await workCheckout(item);

      if (path && (await canonical(path)) === wanted) keys.push(item.key);
    }

    return keys;
  },
  ask: async ({ path, key }, prompt, owner) => {
    if (key) {
      await sources.conversations.message(key, prompt, 'followUp', crypto.randomUUID());

      return key;
    }

    return (
      await sources.chats.createChat(
        { content: prompt, folder: path, mode: 'folder', vm: null },
        owner,
      )
    ).key;
  },
  complete: sources.complete,
  passes,
  trash,
  avatars,
});
