import type { RefMap } from './refs';
import type { Git } from './run';

const PAGE = 50;
const KEPT = 8;

type Listed = { name: string; email: string; latest: number; commit: string };

const readAuthors = async (git: Git, refs: RefMap) => {
  const listed = await git.read([
    'log',
    '--format=%an%x1f%ae%x1f%at%x1f%H',
    '--branches',
    '--tags',
    '--remotes',
    ...(refs.head ? ['HEAD'] : []),
    '--',
  ]);

  const authors = new Map<string, Listed>();

  for (const line of listed.split('\n')) {
    const [name, email, time, commit] = line.split('\u001f');

    if (email === undefined || commit === undefined) continue;

    const key = email.toLowerCase();
    const known = authors.get(key);
    const at = Number(time);

    if (!known) authors.set(key, { name, email, latest: at, commit });
    else {
      authors.set(
        key,
        at > known.latest ? { name, email, latest: at, commit } : { ...known, commit },
      );
    }
  }

  return [...authors.values()].toSorted(
    (a, b) => b.latest - a.latest || a.name.localeCompare(b.name),
  );
};

export const createAuthorsReader = () => {
  const lists = new Map<string, Promise<Listed[]>>();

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

  return async (git: Git, refs: RefMap, { query, cursor }: { query: string; cursor?: string }) => {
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
};

export type AuthorsReader = ReturnType<typeof createAuthorsReader>;
