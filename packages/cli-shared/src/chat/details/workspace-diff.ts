import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { WorkspaceDiff } from '@visor/shared/git/diff-scopes';
import { GIT_ROUTES } from '@visor/shared/git/git';
import type { GitCommit } from '@visor/shared/git/git';
import * as z from 'zod/mini';

import { conversationPath, gitPath } from '../backend/actions';
import { GIT_FRESH_MS, gitReadKey } from '../backend/git-reads';
import type { ChangedFile } from '../git/changed-files';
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

export const BINARY_NOTE = 'A binary file, so there are no lines to show.';

const newFile = (path: string): PatchFile => ({
  path,
  added: 0,
  removed: 0,
  binary: false,
  untracked: true,
});

export const useWorkspaceDiff = (chat: string, turn: string, scope?: string) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: gitReadKey('diff', chat, scope, turn),
    queryFn:
      scope === undefined
        ? skipToken
        : async ({ signal }) => {
            const diff = await chats.get(
              `${conversationPath(chat)}/diff?${new URLSearchParams({ scope })}`,
              WorkspaceDiffSchema,
              signal,
            );

            return diff.available
              ? {
                  reason: undefined,
                  files: [...patchFiles(diff.patch), ...diff.untracked.map(newFile)],
                }
              : { reason: diff.reason, files: [] };
          },
    staleTime: GIT_FRESH_MS,
    placeholderData: (previous, query) =>
      query?.queryKey[2] === chat && query.queryKey[3] === scope ? previous : undefined,
  });
};

const commitFiles = ({ files }: GitCommit) => ({
  reason: files.length ? undefined : 'This commit changes no files.',
  files: files.map(({ path, oldPath, added = 0, removed = 0 }): PatchFile => ({
    path,
    ...(oldPath ? { from: oldPath } : {}),
    added,
    removed,
    binary: false,
  })),
});

export const useCommit = (chat: string, id?: string) => {
  const { chats } = useApp();
  const { path, answer } = GIT_ROUTES.commit;

  return useQuery({
    queryKey: ['chat', 'commit', chat, id],
    queryFn:
      id === undefined
        ? skipToken
        : ({ signal }) => chats.get(gitPath(path, chat, { id }), answer, signal),
    staleTime: Infinity,
  });
};

export const useCommitFiles = (chat: string, id?: string) => {
  const { data, error, isPending, isPlaceholderData } = useCommit(chat, id);

  return { data: data && commitFiles(data), error, isPending, isPlaceholderData };
};

type SideDiffOptions = { chat: string; turn: string; path: string; side: ChangedFile['side'] };

export const useSideDiff = ({ chat, turn, path, side }: SideDiffOptions) => {
  const { chats } = useApp();
  const route = GIT_ROUTES.file;

  return useQuery({
    queryKey: gitReadKey('new-file', chat, side, path, turn),
    queryFn: ({ signal }) =>
      chats.get(gitPath(route.path, chat, { path, side }), route.answer, signal),
    staleTime: GIT_FRESH_MS,
    placeholderData: (previous, query) =>
      query?.queryKey[3] === side && query.queryKey[4] === path ? previous : undefined,
  });
};

type FilePatchOptions = { chat: string; turn: string; file?: PatchFile; commit?: string };

export const useFilePatch = ({ chat, turn, file, commit }: FilePatchOptions) => {
  const { chats } = useApp();
  const unread = file && !file.binary && file.patch === undefined ? file.path : undefined;

  const { data, error } = useQuery({
    queryKey: gitReadKey('new-file', chat, unread, commit ?? turn),
    queryFn:
      unread === undefined
        ? skipToken
        : ({ signal }) =>
            commit
              ? chats.get(
                  gitPath(GIT_ROUTES.commitFile.path, chat, { id: commit, path: unread }),
                  GIT_ROUTES.commitFile.answer,
                  signal,
                )
              : chats.get(
                  gitPath(GIT_ROUTES.file.path, chat, { path: unread, side: 'unstaged' }),
                  GIT_ROUTES.file.answer,
                  signal,
                ),
    staleTime: GIT_FRESH_MS,
  });

  return { patch: file?.patch ?? data?.patch, binary: file?.binary || data?.binary, error };
};
