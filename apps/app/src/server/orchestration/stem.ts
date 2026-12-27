import { isTicketKey } from '@visor/shared/tasks/local-tasks';

const STEM_WORDS_LIMIT = 24;

const titleSlug = (title: string) => {
  const words =
    title
      .normalize('NFKD')
      .replaceAll(/\p{M}/gu, '')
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

export const branchStem = ({ key, summary }: { key: string; summary: string }) => {
  if (isTicketKey(key)) return key;

  const piece = /[0-9a-f]{4}/.exec(key.slice(key.indexOf('-') + 1))?.[0] ?? 'part';

  return `${titleSlug(summary)}-${piece}`;
};
