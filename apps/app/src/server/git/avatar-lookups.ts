import { getLogger } from '@logtape/logtape';
import { GITHUB_REPOSITORY } from '@visor/shared/github/github';
import { lenient, looseList, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { repositoryIdentity } from '~/server/chats/repository-identity';
import type { GithubFetch } from '~/server/github/rest';

import { keyOfAccount } from './avatar-keys';
import { RETRY_MS } from './avatar-rows';
import type { AvatarRows } from './avatar-rows';

const logger = getLogger(['visor', 'git', 'avatars']);

const LOOKUPS_AT_ONCE = 3;

export type Sighting = { name: string; email: string; commit: string };

export type Lookup = { hash: string; commits: string[] };

const githubRepository = async (checkout: string) => {
  const identity = await repositoryIdentity(checkout);

  const repository = identity?.startsWith('github.com/')
    ? identity.slice('github.com/'.length)
    : '';

  return GITHUB_REPOSITORY.test(repository) &&
    !repository.split('/').some((part) => /^\.+$/.test(part))
    ? repository
    : undefined;
};

type Job = Lookup & { repository: Promise<string | undefined> };

const AuthorSchema = z.object({
  login: LooseTextSchema,
  avatar_url: LooseTextSchema,
});

const CommitsSchema = looseList(lenient({ author: z.catch(z.optional(AuthorSchema), undefined) }));

const accountOf = async (github: GithubFetch, repository: string, commit: string) => {
  const response = await github(`repos/${repository}/commits?sha=${commit}&per_page=1`);

  if (response.status === 403 || response.status === 429) {
    await response.body?.cancel();

    throw new Error(`GitHub answered ${response.status}.`);
  }

  if (!response.ok) {
    await response.body?.cancel();

    return undefined;
  }

  const [found] = CommitsSchema.parse(await response.json());

  if (!found) return undefined;

  return found.author ? keyOfAccount(found.author.login, found.author.avatar_url) : null;
};

export const createAvatarLookups = ({
  rows,
  github,
}: {
  rows: AvatarRows;
  github: GithubFetch;
}) => {
  const held = new Map<string, number>();
  const queue: Job[] = [];
  const running = new Set<Promise<void>>();
  let pausedUntil = 0;

  const hold = (hash: string) => held.set(hash, Date.now() + RETRY_MS);

  const lookUp = async ({ hash, commits, repository }: Job) => {
    const named = await repository;

    if (!named) {
      hold(hash);

      return;
    }

    for (const commit of commits) {
      const key = await accountOf(github, named, commit);

      if (key === undefined) continue;

      await rows.write({ emailHash: hash, key, checkedAt: new Date() });
      held.delete(hash);

      return;
    }

    hold(hash);
  };

  const halt = (error: unknown) => {
    logger.debug('GitHub could not say who wrote a commit: {error}', { error });
    pausedUntil = Date.now() + RETRY_MS;

    for (const { hash } of queue.splice(0)) hold(hash);
  };

  const pump = () => {
    while (running.size < LOOKUPS_AT_ONCE) {
      const job = queue.shift();

      if (!job) return;

      const started: Promise<void> = lookUp(job)
        .catch((error: unknown) => {
          hold(job.hash);
          halt(error);
        })
        .finally(() => {
          running.delete(started);
          pump();
        });

      running.add(started);
    }
  };

  return {
    fill: (checkout: string, wanted: Lookup[]) => {
      if (Date.now() < pausedUntil) return;

      const due = wanted.filter(({ hash }) => (held.get(hash) ?? 0) <= Date.now());

      if (!due.length) return;

      const repository = githubRepository(checkout).catch(() => undefined);

      for (const lookup of due) {
        held.set(lookup.hash, Infinity);
        queue.push({ ...lookup, repository });
      }

      pump();
    },
    idle: async () => {
      while (running.size) await Promise.all(running);
    },
  };
};
