import { partialMatchKey, queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { patchFiles } from '@visor/cli-shared/code/patch-files';
import type { PatchFile } from '@visor/cli-shared/code/patch-files';
import { apiPath } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { fileFingerprint } from '@visor/shared/code/viewed-files';
import type { WorkspaceDiff } from '@visor/shared/git/diff-scopes';
import { GIT_ROUTES } from '@visor/shared/git/git';
import type { GitCommit } from '@visor/shared/git/git';
import { GIT_FRESH_MS } from '@visor/shared/git/status-poll';
import * as z from 'zod/mini';

import { gitPath } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import { commitKey, gitReadKey } from '../backend/query-keys';
import type { ChangedFile } from '../git/changed-files';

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
              withQuery(apiPath('chatDiff', { key: chat }), { scope }),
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
      query && partialMatchKey(query.queryKey, gitReadKey('diff', chat, scope))
        ? previous
        : undefined,
  });
};

const commitFiles = ({ id, files }: GitCommit) => ({
  reason: files.length ? undefined : 'This commit changes no files.',
  files: files.map(({ path, oldPath, added = 0, removed = 0 }): PatchFile => ({
    path,
    ...(oldPath ? { from: oldPath } : {}),
    added,
    removed,
    binary: false,
    fingerprint: fileFingerprint({
      name: path,
      newObjectId: id,
      deletionLines: [],
      additionLines: [],
    }),
  })),
});

export const useCommit = (chat: string, id?: string) => {
  const { chats } = useApp();
  const { path, answer } = GIT_ROUTES.commit;

  return useQuery({
    queryKey: commitKey(chat, id),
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

const sideDiff = (chats: ChatBackend, { chat, turn, path, side }: SideDiffOptions) =>
  queryOptions({
    queryKey: gitReadKey('file', chat, side, path, turn),
    queryFn: ({ signal }) =>
      chats.get(
        gitPath(GIT_ROUTES.file.path, chat, { path, side }),
        GIT_ROUTES.file.answer,
        signal,
      ),
    staleTime: GIT_FRESH_MS,
  });

export const useSideDiff = (options: SideDiffOptions) => {
  const { chats } = useApp();
  const { chat, path, side } = options;

  return useQuery({
    ...sideDiff(chats, options),
    placeholderData: (previous, query) =>
      query && partialMatchKey(query.queryKey, gitReadKey('file', chat, side, path))
        ? previous
        : undefined,
  });
};

const commitDiff = (chats: ChatBackend, chat: string, id: string, path: string) =>
  queryOptions({
    queryKey: commitKey(chat, id, path),
    queryFn: ({ signal }) =>
      chats.get(
        gitPath(GIT_ROUTES.commitFile.path, chat, { id, path }),
        GIT_ROUTES.commitFile.answer,
        signal,
      ),
    staleTime: Infinity,
  });

type FilePatchOptions = { chat: string; turn: string; file?: PatchFile; commit?: string };

export const useFilePatch = ({ chat, turn, file, commit }: FilePatchOptions) => {
  const { chats } = useApp();
  const path = file?.path ?? '';

  const { data, error } = useQuery({
    ...(commit
      ? commitDiff(chats, chat, commit, path)
      : sideDiff(chats, { chat, turn, path, side: 'unstaged' })),
    enabled: file !== undefined && !file.binary && file.patch === undefined,
  });

  return { patch: file?.patch ?? data?.patch, binary: file?.binary || data?.binary, error };
};
