import type { GitAuthor, GitAuthorsPage } from '@visor/shared/git';

import type { RefMap } from './refs';
import type { Git } from './run';

const PAGE = 50;
const KEPT = 8;

/** Each repository's authors, by its checkout and refs, so a page or a search reads Git once. */
const lists = new Map<string, Promise<GitAuthor[]>>();

// Counted by email, as the graph's author filter matches them, under the newest name each used.
const readAuthors = async (git: Git, refs: RefMap) => {
  const listed = await git.read([
    'log',
    '--format=%an%x1f%ae',
    '--branches',
    '--tags',
    '--remotes',
    ...(refs.head ? ['HEAD'] : []),
    '--',
  ]);

  const authors = new Map<string, GitAuthor>();

  for (const line of listed.split('\n')) {
    const [name, email] = line.split('\x1f');

    if (email === undefined) continue;

    const key = email.toLowerCase();
    const known = authors.get(key);

    authors.set(
      key,
      known ? { ...known, commits: known.commits + 1 } : { name, email, commits: 1 },
    );
  }

  return [...authors.values()].toSorted(
    (a, b) => b.commits - a.commits || a.name.localeCompare(b.name),
  );
};

const authorsOf = (git: Git, refs: RefMap) => {
  const key = `${git.checkout}\0${refs.fingerprint}`;
  const found = lists.get(key) ?? readAuthors(git, refs);

  lists.delete(key);
  lists.set(key, found);
  found.catch(() => lists.delete(key));

  for (const old of lists.keys()) {
    if (lists.size <= KEPT) break;

    lists.delete(old);
  }

  return found;
};

/** One page of the authors whose name or email holds `query`, most commits first. */
export const authorsPage = async (
  git: Git,
  refs: RefMap,
  { query, cursor }: { query: string; cursor?: string },
): Promise<GitAuthorsPage> => {
  const wanted = query.toLowerCase();

  const matching = (await authorsOf(git, refs)).filter(
    ({ name, email }) =>
      name.toLowerCase().includes(wanted) || email.toLowerCase().includes(wanted),
  );

  const offset = Number(cursor ?? 0) || 0;

  return {
    authors: matching.slice(offset, offset + PAGE),
    cursor: offset + PAGE < matching.length ? String(offset + PAGE) : null,
  };
};
