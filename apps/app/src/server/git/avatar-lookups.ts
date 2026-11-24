import { getLogger } from '@logtape/logtape';
import { GITHUB_REPOSITORY } from '@visor/shared/github';
import { isRecord, list, text } from '@visor/shared/json-shape';

import { repositoryIdentity } from '@/server/chats/repository-identity';
import type { GithubFetch } from '@/server/github/rest';

import { keyOfAccount } from './avatar-keys';
import type { AvatarRows } from './avatar-rows';

const logger = getLogger(['visor', 'git', 'avatars']);

// How long an email GitHub couldn't answer for is left alone, so a signed-out gh or a rate limit
// isn't asked again with every page.
const RETRY_MS = 10 * 60 * 1000;
const LOOKUPS_AT_ONCE = 3;

/** Someone a commit names, and one of the commits they wrote, which GitHub can say who wrote. */
export type Sighting = { name: string; email: string; commit: string };

// The repository a checkout's origin is on GitHub, as OWNER/REPO.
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

/**
 * Asks GitHub in the background who wrote commits, once per email: its answer, even that it has
 * no account, is kept for a week. An email GitHub couldn't answer for waits a few minutes.
 */
export const createAvatarLookups = ({
  rows,
  github,
}: {
  rows: AvatarRows;
  github: GithubFetch;
}) => {
  // Emails not to look up before the time given: Infinity while one is under way.
  const held = new Map<string, number>();
  const lookups = new Set<Promise<void>>();

  const hold = (hash: string) => held.set(hash, Date.now() + RETRY_MS);

  // The account GitHub has for a commit's author: its picture's key, or null when it has none.
  // Undefined means it couldn't say, like a commit that was never pushed.
  const accountOf = async (repository: string, commit: string) => {
    const response = await github(`repos/${repository}/commits?sha=${commit}&per_page=1`);

    if (!response.ok) {
      await response.body?.cancel();

      return undefined;
    }

    const [found] = list(await response.json());

    if (!found) return undefined;

    const author = found.author;

    return isRecord(author) ? keyOfAccount(text(author.login), text(author.avatar_url)) : null;
  };

  const lookUp = async (checkout: string, due: [string, Sighting][]) => {
    const repository = await githubRepository(checkout);
    const waiting = [...due];

    const work = async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const [hash, { commit }] = next;

        try {
          const key = repository ? await accountOf(repository, commit) : undefined;

          if (key === undefined) {
            hold(hash);
            continue;
          }

          await rows.write({ emailHash: hash, key, checkedAt: new Date() });
          held.delete(hash);
        } catch (error) {
          logger.debug('GitHub could not say who wrote a commit: {error}', { error });
          hold(hash);

          // GitHub being unreachable or signed out is no better for the next one.
          for (const [rest] of waiting.splice(0)) hold(rest);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(LOOKUPS_AT_ONCE, due.length) }, work));
  };

  return {
    /** Looks up these emails, by hash, unless one is under way or waiting after a failure. */
    fill: (checkout: string, wanted: [string, Sighting][]) => {
      const due = wanted.filter(([hash]) => (held.get(hash) ?? 0) <= Date.now());

      if (!due.length) return;

      for (const [hash] of due) held.set(hash, Infinity);

      const lookup: Promise<void> = lookUp(checkout, due)
        .catch((error: unknown) => {
          logger.debug('A GitHub avatar lookup failed: {error}', { error });

          for (const [hash] of due) hold(hash);
        })
        .finally(() => lookups.delete(lookup));

      lookups.add(lookup);
    },
    /** Settles once the lookups started so far have. */
    idle: async () => {
      await Promise.all(lookups);
    },
  };
};
