import { skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import type { WorkspaceDiff } from '@visor/shared/git/diff-scopes';
import { GIT_ROUTES } from '@visor/shared/git/git';
import * as z from 'zod/mini';

import { conversationPath, gitPath } from '../backend/actions';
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
    queryKey: ['chat', 'diff', chat, scope, turn],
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

export const useCommitFiles = (chat: string, id?: string) => {
  const { chats } = useApp();
  const { path, answer } = GIT_ROUTES.commit;

  return useQuery({
    queryKey: ['chat', 'commit', chat, id],
    queryFn:
      id === undefined
        ? skipToken
        : async ({ signal }) => {
            const { files } = await chats.get(gitPath(path, chat, { id }), answer, signal);

            return {
              reason: files.length ? undefined : 'This commit changes no files.',
              files: files.map(({ oldPath, added = 0, removed = 0, ...file }): PatchFile => ({
                path: file.path,
                ...(oldPath ? { from: oldPath } : {}),
                added,
                removed,
                binary: false,
              })),
            };
          },
    staleTime: Infinity,
  });
};

type FilePatchOptions = { chat: string; turn: string; file?: PatchFile; commit?: string };

export const useFilePatch = ({ chat, turn, file, commit }: FilePatchOptions) => {
  const { chats } = useApp();
  const unread = file && !file.binary && file.patch === undefined ? file.path : undefined;

  const { data, error } = useQuery({
    queryKey: ['chat', 'new-file', chat, unread, commit ?? turn],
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
    staleTime: FRESH_MS,
  });

  return { patch: file?.patch ?? data?.patch, binary: file?.binary || data?.binary, error };
};
