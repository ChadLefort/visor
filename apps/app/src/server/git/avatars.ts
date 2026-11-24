import { randomBytes } from 'node:crypto';

import { GIT_API_ROOT, type GitAuthorPerson } from '@visor/shared/git';

import { memoPromise } from '@/server/cache/promises';
import type { SecretRow } from '@/server/database/secret-rows';
import type { GithubFetch } from '@/server/github/rest';

import { type AvatarImageDependencies, createAvatarImages } from './avatar-images';
import { hashOf, noreplyKey, toneOf } from './avatar-keys';
import { createAvatarLookups, type Sighting } from './avatar-lookups';
import { type AvatarRows, REFRESH_MS } from './avatar-rows';
import type { Git } from './run';

export type AvatarDependencies = AvatarImageDependencies & {
  rows: AvatarRows;
  github: GithubFetch;
  secret: SecretRow;
};

const COMMITS_TRIED = 3;

/**
 * Authors' pictures. Git answers at once with what's known; an email GitHub hasn't been asked about
 * is looked up in the background. A noreply address needs no lookup.
 */
export const createAvatars = ({ rows, github, secret, ...images }: AvatarDependencies) => {
  const lookups = createAvatarLookups({ rows, github });

  const secretOf = memoPromise(async () => {
    const saved = await secret.read();

    if (typeof saved === 'string' && saved) return saved;

    const made = randomBytes(32).toString('hex');

    await secret.write(made);

    return made;
  });

  return {
    pictures: async (git: Git, sightings: readonly Sighting[]) => {
      const key = await secretOf();
      const hashed = (email: string) => hashOf(key, email);
      const emails = new Map<string, string[]>();

      for (const { email, commit } of sightings)
        if (!noreplyKey(email))
          emails.set(hashed(email), [...(emails.get(hashed(email)) ?? []), commit]);

      const known = new Map(
        (await rows.read([...emails.keys()])).map((row) => [row.emailHash, row]),
      );

      lookups.fill(
        git.checkout,
        [...emails].flatMap(([hash, commits]) => {
          const row = known.get(hash);

          // The oldest commits, which are likeliest to be pushed, tried first.
          return !row || Date.now() - row.checkedAt.getTime() >= REFRESH_MS
            ? [{ hash, commits: commits.slice(-COMMITS_TRIED).toReversed() }]
            : [];
        }),
      );

      return ({ name, email }: { name: string; email: string }): GitAuthorPerson => {
        const picture = noreplyKey(email) ?? known.get(hashed(email))?.key;

        return {
          name,
          email,
          avatar: picture ? `${GIT_API_ROOT}/avatar/${picture}` : null,
          tone: toneOf(hashed(email)),
        };
      };
    },
    image: createAvatarImages(images),
    idle: lookups.idle,
  };
};

export type GitAvatars = ReturnType<typeof createAvatars>;
