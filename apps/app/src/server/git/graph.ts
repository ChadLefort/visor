import { getLogger } from '@logtape/logtape';
import { GIT_LANE_COLORS, GIT_SEARCH_MATCHES } from '@visor/shared/git/git';
import type { GitGraphQuery, GitGraphSearch } from '@visor/shared/git/git';
import { RequestError } from '@visor/shared/responses';

import { defaultBranch } from '~/server/workspaces/git-policy';

import { createCommitGraph } from './commit-graph';
import type { CommitGraph } from './commit-graph';
import { emptyLanes, layOut } from './layout';
import type { LaneState } from './layout';
import { pillsByCommit, readRefs } from './refs';
import type { RefMap } from './refs';
import { READ_TIMEOUT_MS } from './run';
import type { Git } from './run';

const logger = getLogger(['visor', 'git', 'graph']);

const PAGE = 200;
const OWN_LIMIT = 1000;
const KEPT_CURSORS = 200;

const FIELDS = ['%H', '%h', '%P', '%an', '%ae', '%aI', '%s'].join('%x1f');

type Settings = Omit<GitGraphQuery, 'cursor'>;

type Cursor = { key: string; settings: Settings; offset: number; state: LaneState };

const restart = () =>
  new RequestError('stale', 'The history moved since this page. Load the graph again.');

const named = (refs: RefMap, names: readonly string[]) =>
  names.map((name) => {
    if (name === 'HEAD' && refs.head) return { ref: 'HEAD', target: refs.head };

    const found = refs.refs.find((ref) => ref.name === name || ref.ref === name);

    if (!found) {
      throw new RequestError('invalid-request', `There's no branch called ${name}.`);
    }

    return { ref: found.ref, target: found.target };
  });

const listOf = (value: string | string[] | undefined) =>
  value === undefined ? [] : typeof value === 'string' ? [value] : value;

type Walk = { sets: string[]; names: string[] };

const scopeTips = async (git: Git, refs: RefMap, { scope, remotes }: Settings) => {
  if (scope === 'all') {
    return {
      sets: ['--branches', '--tags', ...(remotes ? ['--remotes'] : [])],
      names: refs.head ? ['HEAD'] : [],
    };
  }

  const main = await defaultBranch(git.checkout);
  const local = main && refs.refs.find((entry) => entry.ref === `refs/heads/${main.name}`);

  const upstream = await git.run(
    ['rev-parse', '--symbolic-full-name', '--verify', '--quiet', '@{upstream}'],
    { timeout: READ_TIMEOUT_MS },
  );

  return {
    sets: [],
    names: [
      ...(refs.head ? ['HEAD'] : []),
      ...(upstream.ok ? [upstream.stdout.trim()] : []),
      ...(main ? [main.ref] : []),
      ...(local && local.ref !== main?.ref ? [local.ref] : []),
    ],
  };
};

// Ref-set flags go before --end-of-options because Git treats everything after it as a ref name.
const tips = async (git: Git, refs: RefMap, settings: Settings): Promise<Walk> => {
  const focus = named(refs, listOf(settings.focus)).map((entry) => entry.ref);

  if (focus.length && settings.others === 'hide') return { sets: [], names: focus };

  const from = await scopeTips(git, refs, settings);

  return { sets: from.sets, names: [...new Set([...from.names, ...focus])] };
};

const ownCommits = async (git: Git, refs: RefMap) => {
  const main = await defaultBranch(git.checkout);
  const current = refs.refs.find((ref) => ref.current);

  if (!main || !current || current.name === main.name) return new Set<string>();

  const listed = await git.run(
    ['rev-list', `--max-count=${OWN_LIMIT}`, 'HEAD', '--not', main.ref],
    { timeout: READ_TIMEOUT_MS },
  );

  return new Set(listed.ok ? listed.stdout.split('\n').filter(Boolean) : []);
};

const isFlat = (settings: Settings) =>
  settings.others === 'hide' && listOf(settings.author).length > 0;

const walkArgs = (from: Walk, settings: Settings) => [
  ...(isFlat(settings)
    ? ['--fixed-strings', ...listOf(settings.author).map((email) => `--author=<${email}>`)]
    : ['--topo-order']),
  ...from.sets,
  '--end-of-options',
  ...from.names,
  '--',
];

const HASH = /^[\da-f]{4,64}$/i;

const search = async (
  git: Git,
  from: Walk,
  settings: Settings,
  query: string,
): Promise<GitGraphSearch> => {
  if (!from.sets.length && !from.names.length) return { total: 0, matches: [] };

  const wanted = query.toLowerCase();
  const hash = HASH.test(query) ? wanted : undefined;

  const byMessage = new Set<string>();
  const rows: string[] = [];
  const byPerson = new Set<number>();

  await Promise.all([
    git.scan(
      [
        'rev-list',
        '--fixed-strings',
        '--regexp-ignore-case',
        `--grep=${query}`,
        ...walkArgs(from, settings),
      ],
      '\n',
      (id) => byMessage.add(id),
    ),
    git.scan(
      ['log', '-z', '--format=%H%x1f%an%x1f%ae', ...walkArgs(from, settings)],
      '\0',
      (record) => {
        const [id, name, email] = record.split('\u001f');

        if (!id) return;

        if (
          (hash !== undefined && id.startsWith(hash)) ||
          name.toLowerCase().includes(wanted) ||
          email.toLowerCase().includes(wanted)
        ) {
          byPerson.add(rows.length);
        }

        rows.push(id);
      },
    ),
  ]);

  const found = rows.flatMap((id, row) =>
    byPerson.has(row) || byMessage.has(id) ? [{ id, row }] : [],
  );

  return { total: found.length, matches: found.slice(0, GIT_SEARCH_MATCHES) };
};

const readCommits = async (git: Git, from: Walk, settings: Settings, offset: number) => {
  if (!from.sets.length && !from.names.length) return [];

  const output = await git.read([
    'log',
    '-z',
    `--format=${FIELDS}`,
    `--skip=${offset}`,
    `--max-count=${PAGE + 1}`,
    ...walkArgs(from, settings),
  ]);

  return output
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [id, short, parents, name, email, date, subject] = record.split('\u001f');

      return {
        id,
        short,
        parents: parents ? parents.split(' ') : [],
        author: { name, email },
        date,
        subject,
      };
    });
};

const focusedTips = (refs: RefMap, settings: Settings) =>
  settings.others === 'dim' ? named(refs, listOf(settings.focus)).map((entry) => entry.target) : [];

const dimmer = (settings: Settings) => {
  const focus = settings.others === 'dim' && listOf(settings.focus).length > 0;
  const authors = new Set(listOf(settings.author).map((email) => email.toLowerCase()));
  const byAuthor = settings.others === 'dim' && authors.size > 0;

  return (focused: boolean, email: string) =>
    (focus && !focused) || (byAuthor && !authors.has(email.toLowerCase()));
};

const keepCursor = (cursors: Map<string, Cursor>, cursor: Cursor) => {
  const id = crypto.randomUUID();

  cursors.set(id, cursor);

  for (const old of cursors.keys()) {
    if (cursors.size <= KEPT_CURSORS) break;

    cursors.delete(old);
  }

  return id;
};

type Drawn = { refs: RefMap; own: ReadonlySet<string>; settings: Settings; state: LaneState };

const laidRows = (
  page: Awaited<ReturnType<typeof readCommits>>,
  { refs, own, settings, state }: Drawn,
) => {
  const pills = pillsByCommit(refs);
  const dim = dimmer(settings);
  const flat = isFlat(settings);

  return page.map((commit) => {
    const { focused, ...laid } = flat
      ? { lane: 0, color: GIT_LANE_COLORS[0], segments: [], hidden: 0, focused: false }
      : layOut(state, commit, settings.lanes);

    return {
      ...commit,
      pills: pills.get(commit.id) ?? [],
      ...laid,
      own: own.has(commit.id),
      dim: !flat && dim(focused, commit.author.email),
    };
  });
};

export const createGraphReader = (commitGraph: CommitGraph = createCommitGraph()) => {
  // Open lane state across 2,000+ refs is too large for a URL cursor.
  const cursors = new Map<string, Cursor>();

  return async (git: Git, query: GitGraphQuery) => {
    const { cursor, ...asked } = query;
    const refs = await readRefs(git);
    const key = `${git.checkout}\0${refs.fingerprint}`;
    const known = cursor === undefined ? undefined : cursors.get(cursor);

    if (cursor !== undefined && known?.key !== key) throw restart();

    const settings: Settings = known?.settings ?? asked;
    const offset = known?.offset ?? 0;

    if (cursor === undefined) {
      void commitGraph.start(git).catch((error: unknown) => {
        logger.debug('No commit-graph check: {error}', { error });
      });
    }

    const state: LaneState = structuredClone(
      known?.state ?? emptyLanes(focusedTips(refs, settings)),
    );

    const from = await tips(git, refs, settings);

    const [commits, own, found] = await Promise.all([
      readCommits(git, from, settings, offset),
      ownCommits(git, refs),
      cursor === undefined && settings.query ? search(git, from, settings, settings.query) : null,
    ]);

    const page = commits.slice(0, PAGE);
    const rows = laidRows(page, { refs, own, settings, state });
    const folded = rows.some((row) => row.hidden > 0);

    return {
      rows,
      search: found,
      lanes: Math.max(
        1,
        ...rows.flatMap((row) => [
          row.lane + 1,
          ...row.segments.map((segment) => Math.max(segment.from, segment.to) + 1),
        ]),
      ),
      overflow: folded ? settings.lanes - 1 : null,
      hidden: Math.max(0, ...rows.map((row) => row.hidden)),
      cursor:
        commits.length > PAGE
          ? keepCursor(cursors, { key, settings, offset: offset + PAGE, state })
          : null,
    };
  };
};
