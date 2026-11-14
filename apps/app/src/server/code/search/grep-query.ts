import type { GrepMode } from '@ff-labs/fff-bun';
import { type CodeGrepOptions, wholeWordPattern } from '@visor/shared/code/code';

const pathGlob = (path: string) => {
  if (path.endsWith('/')) return path;

  // With no slash it could be at any depth, as in a .gitignore.
  if (/[*?[{]/.test(path)) return path.includes('/') ? path : `**/${path}`;

  // A path with no wildcard or slash at the end is text to FFF, which would then look for it.
  return /.\.\w+$/.test(path) ? `**/${path}` : `${path}/`;
};

const pathConstraint = (token: string) => {
  const negated = token.startsWith('!');
  const path = token.slice(negated ? 1 : 0).replace(/^\.\//, '');

  return `${negated ? '!' : ''}${pathGlob(path)}`;
};

// Commas inside `*.{ts,tsx}` stay with it. FFF wants a file to pass every constraint, and several
// paths mean any of them, so those go in one glob. What's left out is still left out of all of them.
const pathConstraints = (paths: string) => {
  const all = paths
    .split(/\s+|,(?![^{]*\})/)
    .filter(Boolean)
    .map(pathConstraint);

  const wanted = all.filter((item) => !item.startsWith('!'));
  const unwanted = all.filter((item) => item.startsWith('!'));

  if (wanted.length < 2) return all;

  const either = wanted.map((item) => (item.endsWith('/') ? `${item}**` : item)).join(',');

  return [`{${either}}`, ...unwanted];
};

/** What FFF is asked: paths lead the query, which is how it takes them. */
export const grepRequest = (
  query: string,
  mode: GrepMode,
  { matchCase, wholeWord, paths = '' }: CodeGrepOptions,
) => {
  const whole = wholeWord && mode !== 'fuzzy';
  const text = whole ? wholeWordPattern(query, mode) : query;

  return {
    pattern: [...pathConstraints(paths), text].join(' '),
    mode: whole ? ('regex' as const) : mode,
    smartCase: !matchCase,
  };
};
