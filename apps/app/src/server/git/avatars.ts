import { GIT_API_ROOT, type GitAuthorPerson } from '@visor/shared/git';

import type { GithubFetch } from '@/server/github/rest';

import { type AvatarImageDependencies, createAvatarImages } from './avatar-images';
import { hashOf, noreplyKey, toneOf } from './avatar-keys';
import { createAvatarLookups, type Sighting } from './avatar-lookups';
import { type AvatarRows, REFRESH_MS } from './avatar-rows';
import type { Git } from './run';

export type AvatarDependencies = AvatarImageDependencies & {
  rows: AvatarRows;
  github: GithubFetch;
};

/**
 * Authors' pictures. Git answers at once with what's known, and an email GitHub hasn't been asked
 * about, or not for a week, is looked up in the background for the next answer. A GitHub noreply
 * address needs no lookup; any other is found through the commit it signed, on repositories whose
 * origin is on GitHub.
 */
export const createAvatars = ({ rows, github, ...images }: AvatarDependencies) => {
  const lookups = createAvatarLookups({ rows, github });

  return {
    /**
     * Each author's picture and monogram colour, for the checkout's commits. Unknown emails are
     * looked up in the background and show once they're found.
     */
    pictures: async (git: Git, sightings: readonly Sighting[]) => {
      const emails = new Map<string, Sighting>();

      for (const sighting of sightings) {
        const hash = hashOf(sighting.email);

        if (!emails.has(hash) && !noreplyKey(sighting.email)) emails.set(hash, sighting);
      }

      const known = new Map(
        (await rows.read([...emails.keys()])).map((row) => [row.emailHash, row]),
      );

      lookups.fill(
        git.checkout,
        [...emails].filter(([hash]) => {
          const row = known.get(hash);

          return !row || Date.now() - row.checkedAt.getTime() >= REFRESH_MS;
        }),
      );

      return ({ name, email }: { name: string; email: string }): GitAuthorPerson => {
        const key = noreplyKey(email) ?? known.get(hashOf(email))?.key;

        return {
          name,
          email,
          avatar: key ? `${GIT_API_ROOT}/avatar/${key}` : null,
          tone: toneOf(hashOf(email)),
        };
      };
    },
    image: createAvatarImages(images),
    idle: lookups.idle,
  };
};

export type GitAvatars = ReturnType<typeof createAvatars>;
