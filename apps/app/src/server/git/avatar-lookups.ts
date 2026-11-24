import { getLogger } from '@logtape/logtape';
import { GITHUB_REPOSITORY } from '@visor/shared/github';
import { isRecord, list, text } from '@visor/shared/json-shape';

import { repositoryIdentity } from '@/server/chats/repository-identity';
import type { GithubFetch } from '@/server/github/rest';

import { keyOfAccount } from './avatar-keys';
import type { AvatarRows } from './avatar-rows';

const logger = getLogger(['visor', 'git', 'avatars']);

// A signed-out gh or a rate limit holds every lookup back, so it isn't retried with each page.
const RETRY_MS = 10 * 60 * 1000;
const LOOKUPS_AT_ONCE = 3;

export type Sighting = { name: string; email: string; commit: string };

export type Lookup = { hash: string; commits: string[] };

// GitHub refusing a read, or being unreachable, is the same for every other email.
class GithubUnavailable extends Error {}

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

/** Looks up who wrote commits in the background, once per email, a few reads at a time. */
export const createAvatarLookups = ({
  rows,
  github,
}: {
  rows: AvatarRows;
  github: GithubFetch;
}) => {
  // Emails not to look up before the time given: Infinity while one is queued or under way.
  const held = new Map<string, number>();
  const queue: Job[] = [];
  const running = new Set<Promise<void>>();
  let pausedUntil = 0;

  const hold = (hash: string) => held.set(hash, Date.now() + RETRY_MS);

  // The account GitHub has for a commit's author: its picture's key, or null when it has none.
  // Undefined means it couldn't say about this commit, like one that was never pushed.
  const accountOf = async (repository: string, commit: string) => {
    const response = await github(`repos/${repository}/commits?sha=${commit}&per_page=1`);

    if (response.status === 403 || response.status === 429) {
      await response.body?.cancel();

      throw new GithubUnavailable(`GitHub answered ${response.status}.`);
    }

    if (!response.ok) {
      await response.body?.cancel();

      return undefined;
    }

    const [found] = list(await response.json());

    if (!found) return undefined;

    const author = found.author;

    return isRecord(author) ? keyOfAccount(text(author.login), text(author.avatar_url)) : null;
  };

  const lookUp = async ({ hash, commits, repository }: Job) => {
    const named = await repository;

    if (!named) {
      hold(hash);

      return;
    }

    for (const commit of commits) {
      const key = await accountOf(named, commit);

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
