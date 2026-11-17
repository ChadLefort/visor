import { isTicketKey } from '@visor/shared/tasks/local-tasks';

const STEM_WORDS_LIMIT = 24;

// Up to a handful of the title's words, in plain lowercase ASCII.
const titleSlug = (title: string) => {
  const words =
    title
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? [];

  let slug = '';

  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word.slice(0, STEM_WORDS_LIMIT);

    if (next.length > STEM_WORDS_LIMIT) break;

    slug = next;
  }

  return slug || 'split';
};

/**
 * What a split's branches start with: a ticket's key as it is, or for a generated key, like a
 * chat's, a short slug of the title and the first four hex characters of the key, like
 * `test-split-runs-f8ff`.
 */
export const branchStem = ({ key, summary }: { key: string; summary: string }) => {
  if (isTicketKey(key)) return key;

  const piece = /[0-9a-f]{4}/.exec(key.slice(key.indexOf('-') + 1))?.[0] ?? 'part';

  return `${titleSlug(summary)}-${piece}`;
};
