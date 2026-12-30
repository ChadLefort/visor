import { queryOptions } from '@tanstack/react-query';
import {
  COMMIT_RESOLVE_LIMIT,
  COMMIT_RESOLVE_PATH,
  GitResolvedSchema,
} from '@visor/shared/git/commit-ids';
import type { GitResolvedCommit } from '@visor/shared/git/commit-ids';
import { post } from '@visor/ui/api';

import { chunkIds } from '~/web/data/lookups';

type Asked = { hashes: Set<string>; commits: Promise<Map<string, GitResolvedCommit>> };

const WAIT_MS = 30;

const asked = new Map<string, Asked>();

const resolveAsked = async (conversation: string, hashes: Set<string>) => {
  await new Promise((resolve) => {
    setTimeout(resolve, WAIT_MS);
  });
  asked.delete(conversation);

  const answers = await Promise.all(
    chunkIds([...hashes], COMMIT_RESOLVE_LIMIT).map((batch) =>
      post(
        `${COMMIT_RESOLVE_PATH}?${new URLSearchParams({ key: conversation })}`,
        GitResolvedSchema,
        { hashes: batch },
      ),
    ),
  );

  return new Map(answers.flatMap(({ commits }) => Object.entries(commits)));
};

const startAsking = (conversation: string) => {
  const hashes = new Set<string>();
  const started = { hashes, commits: resolveAsked(conversation, hashes) };

  asked.set(conversation, started);

  return started;
};

const resolveLater = async (conversation: string, hash: string): Promise<GitResolvedCommit> => {
  const { hashes, commits } = asked.get(conversation) ?? startAsking(conversation);

  hashes.add(hash);

  return (await commits).get(hash) ?? { state: 'missing' };
};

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
