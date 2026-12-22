import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { WorkspaceDiff } from '@visor/shared/git/diff-scopes';
import { GIT_ROUTES } from '@visor/shared/git/git';
import * as z from 'zod/mini';

import { conversationPath } from '../backend/actions';
import { patchFiles } from './patch-files';
import type { PatchFile } from './patch-files';

const WorkspaceDiffSchema = z.discriminatedUnion('available', [
  z.object({ available: z.literal(false), scope: z.string(), reason: z.string() }),
  z.object({
    available: z.literal(true),
    scope: z.string(),
    patch: z.string(),
    branch: z.string(),
    base: z.string(),
    baseBranch: z.optional(z.string()),
    untracked: z.array(z.string()),
    capturedAt: z.string(),
  }),
]) satisfies z.ZodMiniType<WorkspaceDiff>;

const FRESH_MS = 5000;

const newFile = (path: string): PatchFile => ({ path, added: 0, removed: 0, binary: false });

const gitPath = (path: string, chat: string, query: Record<string, string>) =>
  `${path}?${new URLSearchParams({ key: chat, ...query })}`;

export const useWorkspaceDiff = (chat: string, scope: string, turn: string) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: ['chat', 'diff', chat, scope, turn],
    queryFn: async ({ signal }) => {
      const diff = await chats.get(
        `${conversationPath(chat)}/diff?${new URLSearchParams({ scope })}`,
        WorkspaceDiffSchema,
        signal,
      );

      return diff.available
        ? { files: [...patchFiles(diff.patch), ...diff.untracked.map(newFile)] }
        : { reason: diff.reason, files: [] };
    },
    staleTime: FRESH_MS,
    placeholderData: (previous, query) =>
      query?.queryKey[2] === chat && query.queryKey[3] === scope ? previous : undefined,
  });
};

export const useHistory = (chat: string, turn: string) => {
  const { chats } = useApp();
  const { path, answer } = GIT_ROUTES.graph;

  return useQuery({
    queryKey: ['chat', 'history', chat, turn],
    queryFn: ({ signal }) =>
      chats.get(gitPath(path, chat, { scope: 'branch', others: 'hide' }), answer, signal),
    staleTime: FRESH_MS,
    placeholderData: (previous, query) => (query?.queryKey[2] === chat ? previous : undefined),
  });
};

export const useFilePatch = (chat: string, turn: string, file?: PatchFile) => {
  const { chats } = useApp();
  const { path, answer } = GIT_ROUTES.file;
  const unread = file && !file.binary && file.patch === undefined ? file.path : undefined;

  const { data, error } = useQuery({
    queryKey: ['chat', 'new-file', chat, unread, turn],
    queryFn:
      unread === undefined
        ? skipToken
        : ({ signal }) =>
            chats.get(gitPath(path, chat, { path: unread, side: 'unstaged' }), answer, signal),
    staleTime: FRESH_MS,
  });

  return { patch: file?.patch ?? data?.patch, binary: file?.binary || data?.binary, error };
};
