import { realpath } from 'node:fs/promises';

import type { GitPill, GitRef, GitRefsPage } from '@visor/shared/git';

import type { Git } from './run';

const KINDS = [
  ['refs/heads/', 'branch'],
  ['refs/remotes/', 'remote'],
  ['refs/tags/', 'tag'],
] as const;

type Kind = (typeof KINDS)[number][1];

export type RefEntry = {
  ref: string;
  kind: Kind;
  name: string;
  /** The commit it names, through an annotated tag. */
  target: string;
  date: number;
  current: boolean;
  worktree?: string;
};

export type RefMap = {
  /** Changes whenever any ref or HEAD moves, so cached answers keyed by it stay true. */
  fingerprint: string;
  head: string | null;
  refs: RefEntry[];
};

// Visor's own refs, like refs/visor/deleted, and the stash stay out: only these three namespaces.
const FORMAT =
  '%(objectname)%00%(*objectname)%00%(refname)%00%(symref)%00%(creatordate:unix)%00%(HEAD)%00%(worktreepath)';

const sameFolder = async (a: string, b: string) =>
  (await realpath(a).catch(() => a)) === (await realpath(b).catch(() => b));

/** Every branch, remote branch and tag, newest first. */
export const readRefs = async (git: Git): Promise<RefMap> => {
  const [listed, head] = await Promise.all([
    git.read(['for-each-ref', `--format=${FORMAT}`, 'refs/heads', 'refs/remotes', 'refs/tags']),
    git.run(['rev-parse', '--verify', '--quiet', 'HEAD'], { timeout: 15_000 }),
  ]);

  const headId = head.ok ? head.stdout.trim() : null;
  const refs: RefEntry[] = [];

  for (const line of listed.split('\n')) {
    const [object, peeled, ref, symref, date, current, worktree] = line.split('\0');
    const kind = KINDS.find(([prefix]) => ref?.startsWith(prefix));

    if (!kind || symref) continue;

    refs.push({
      ref,
      kind: kind[1],
      name: ref.slice(kind[0].length),
      target: peeled || object,
      date: Number(date),
      current: current === '*',
      ...(worktree && !(await sameFolder(worktree, git.checkout)) ? { worktree } : {}),
    });
  }

  refs.sort((a, b) => b.date - a.date);

  const fingerprint = new Bun.CryptoHasher('sha256').update(`${headId}\n${listed}`).digest('hex');

  return { fingerprint, head: headId, refs };
};

const PILL_KINDS: Record<Kind, GitPill['kind']> = {
  branch: 'branch',
  remote: 'remote',
  tag: 'tag',
};

/** Each commit's labels: HEAD, then branches, remote branches and tags. */
export const pillsByCommit = ({ head, refs }: RefMap) => {
  const pills = new Map<string, GitPill[]>();

  const add = (commit: string, pill: GitPill) =>
    pills.set(commit, [...(pills.get(commit) ?? []), pill]);

  if (head) add(head, { kind: 'head', name: 'HEAD' });

  for (const kind of ['branch', 'remote', 'tag'] as const)
    for (const ref of refs)
      if (ref.kind === kind)
        add(ref.target, {
          kind: PILL_KINDS[kind],
          name: ref.name,
          ...(ref.current ? { current: true } : {}),
        });

  return pills;
};

const REFS_PAGE = 100;

// "ahead 1, behind 2", either part left out when it's none, or "gone" for an upstream deleted.
const parseTrack = (track: string) => ({
  ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0),
  behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
});

const upstreams = async (git: Git, branches: RefEntry[]) => {
  if (!branches.length) return new Map<string, GitRef['upstream']>();

  const listed = await git.read([
    'for-each-ref',
    '--format=%(refname)%00%(upstream:short)%00%(upstream:track,nobracket)',
    ...branches.map((branch) => branch.ref),
  ]);

  return new Map(
    listed.split('\n').flatMap((line) => {
      const [ref, name, track] = line.split('\0');

      return name && track !== 'gone' ? [[ref, { name, ...parseTrack(track ?? '') }]] : [];
    }),
  );
};

/** One page of one kind of ref whose name holds `query`, newest first. */
export const refsPage = async (
  git: Git,
  map: RefMap,
  { kind, query, cursor }: { kind: Kind; query: string; cursor?: string },
): Promise<GitRefsPage> => {
  const wanted = query.toLowerCase();

  const matching = map.refs.filter(
    (ref) => ref.kind === kind && ref.name.toLowerCase().includes(wanted),
  );

  const offset = Number(cursor ?? 0) || 0;
  const page = matching.slice(offset, offset + REFS_PAGE);
  const tracked = await upstreams(git, kind === 'branch' ? page : []);

  return {
    refs: page.map((ref) => ({
      kind: ref.kind,
      name: ref.name,
      target: ref.target,
      date: new Date(ref.date * 1000).toISOString(),
      ...(ref.current ? { current: true } : {}),
      ...(tracked.get(ref.ref) ? { upstream: tracked.get(ref.ref) } : {}),
      ...(ref.worktree ? { worktree: ref.worktree } : {}),
    })),
    cursor: offset + REFS_PAGE < matching.length ? String(offset + REFS_PAGE) : null,
  };
};
