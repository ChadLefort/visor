import { queryOptions } from '@tanstack/react-query';
import {
  COMMIT_RESOLVE_PATH,
  type GitResolvedCommit,
  GitResolvedSchema,
} from '@visor/shared/commit-ids';
import { post } from '@visor/ui/api';

type Waiting = { resolve: (commit: GitResolvedCommit) => void; reject: (error: unknown) => void };

const BATCH = 50;
const WAIT_MS = 30;

/** The ids each conversation's messages asked about since the last request, and who's waiting. */
const asked = new Map<string, Map<string, Waiting[]>>();

// One request for up to a batch of ids, answering everyone waiting on them.
const answer = async (conversation: string, batch: string[], waiting: Map<string, Waiting[]>) => {
  try {
    const { commits } = await post(
      `${COMMIT_RESOLVE_PATH}?${new URLSearchParams({ key: conversation })}`,
      GitResolvedSchema,
      { hashes: batch },
    );

    for (const hash of batch)
      for (const each of waiting.get(hash) ?? [])
        each.resolve(commits[hash] ?? { state: 'missing' });
  } catch (error) {
    for (const hash of batch) for (const each of waiting.get(hash) ?? []) each.reject(error);
  }
};

const flush = async (conversation: string) => {
  const waiting = asked.get(conversation);

  asked.delete(conversation);

  if (!waiting) return;

  const hashes = [...waiting.keys()];

  const batches = Array.from({ length: Math.ceil(hashes.length / BATCH) }, (_, index) =>
    hashes.slice(index * BATCH, (index + 1) * BATCH),
  );

  await Promise.all(batches.map((batch) => answer(conversation, batch, waiting)));
};

// Every id a render names joins one request a moment later, so a long chat asks once, not per id.
const resolveLater = (conversation: string, hash: string) =>
  new Promise<GitResolvedCommit>((resolve, reject) => {
    const waiting = asked.get(conversation) ?? new Map<string, Waiting[]>();

    if (!asked.has(conversation)) {
      asked.set(conversation, waiting);
      setTimeout(() => void flush(conversation), WAIT_MS);
    }

    waiting.set(hash, [...(waiting.get(hash) ?? []), { resolve, reject }]);
  });

/**
 * What an id in a conversation's message names in its checkout, asked for once per conversation and
 * id. A commit's id never moves, so it's kept; one that names nothing is asked again on a reload.
 */
export const commitRefQuery = (conversation: string, hash: string) =>
  queryOptions({
    queryKey: ['git-commit-refs', conversation, hash],
    queryFn: () => resolveLater(conversation, hash),
    staleTime: Infinity,
    retry: false,
    // A read that failed isn't asked again for each message that names the id.
    retryOnMount: false,
  });
