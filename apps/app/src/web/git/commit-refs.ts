import { queryOptions } from '@tanstack/react-query';
import {
  COMMIT_RESOLVE_LIMIT,
  COMMIT_RESOLVE_PATH,
  GitResolvedSchema,
} from '@visor/shared/git/commit-ids';
import type { GitResolvedCommit } from '@visor/shared/git/commit-ids';
import { post } from '@visor/ui/api';

type Waiting = { resolve: (commit: GitResolvedCommit) => void; reject: (error: unknown) => void };

const WAIT_MS = 30;

const asked = new Map<string, Map<string, Waiting[]>>();

const answer = async (conversation: string, batch: string[], waiting: Map<string, Waiting[]>) => {
  try {
    const { commits } = await post(
      `${COMMIT_RESOLVE_PATH}?${new URLSearchParams({ key: conversation })}`,
      GitResolvedSchema,
      { hashes: batch },
    );

    for (const hash of batch) {
      for (const each of waiting.get(hash) ?? []) {
        each.resolve(commits[hash] ?? { state: 'missing' });
      }
    }
  } catch (error) {
    for (const hash of batch) for (const each of waiting.get(hash) ?? []) each.reject(error);
  }
};

const flush = async (conversation: string) => {
  const waiting = asked.get(conversation);

  asked.delete(conversation);

  if (!waiting) return;

  const hashes = [...waiting.keys()];

  const batches = Array.from(
    { length: Math.ceil(hashes.length / COMMIT_RESOLVE_LIMIT) },
    (_, index) => hashes.slice(index * COMMIT_RESOLVE_LIMIT, (index + 1) * COMMIT_RESOLVE_LIMIT),
  );

  await Promise.all(batches.map((batch) => answer(conversation, batch, waiting)));
};

const resolveLater = (conversation: string, hash: string) =>
  new Promise<GitResolvedCommit>((resolve, reject) => {
    const waiting = asked.get(conversation) ?? new Map<string, Waiting[]>();

    if (!asked.has(conversation)) {
      asked.set(conversation, waiting);
      setTimeout(() => void flush(conversation), WAIT_MS);
    }

    waiting.set(hash, [...(waiting.get(hash) ?? []), { resolve, reject }]);
  });

const commitRefKey = (conversation: string, hash: string) =>
  ['git-commit-refs', conversation, hash] as const;

export const commitRefQuery = (conversation: string, hash: string) =>
  queryOptions({
    queryKey: commitRefKey(conversation, hash),
    queryFn: () => resolveLater(conversation, hash),
    staleTime: Infinity,
    retry: false,
    retryOnMount: false,
  });
