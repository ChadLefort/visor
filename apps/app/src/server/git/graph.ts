import { getLogger } from '@logtape/logtape';
import {
  GIT_LANE_COLORS,
  type GitGraphPage,
  type GitGraphQuery,
  type GitGraphRow,
} from '@visor/shared/git';
import { WorkflowControlError } from '@visor/shared/responses';

import { defaultBranch } from '@/server/workspaces/git-policy';

import { startCommitGraph } from './commit-graph';
import { emptyLanes, type LaneState, layOut } from './layout';
import { pillsByCommit, readRefs, type RefMap } from './refs';
import type { Git } from './run';

const logger = getLogger(['visor', 'git', 'graph']);

const PAGE = 200;
const OWN_LIMIT = 1000;
const KEPT_CURSORS = 200;

const FIELDS = ['%H', '%h', '%P', '%an', '%ae', '%aI', '%s'].join('%x1f');

type Settings = Omit<GitGraphQuery, 'cursor'>;

type Cursor = { key: string; settings: Settings; offset: number; state: LaneState };

/**
 * The lane state where each page ended, by an id the page hands out. A layout needs every commit
 * before its page, and with 2,000 refs the open lanes are too many to carry in a URL, so they stay
 * here, the oldest dropped first.
 */
const cursors = new Map<string, Cursor>();

const keep = (cursor: Cursor) => {
  const id = crypto.randomUUID();

  cursors.set(id, cursor);

  for (const old of cursors.keys()) {
    if (cursors.size <= KEPT_CURSORS) break;

    cursors.delete(old);
  }

  return id;
};

const restart = () =>
  new WorkflowControlError('stale', 'The history moved since this page. Load the graph again.');

const named = (refs: RefMap, names: readonly string[]) =>
  names.map((name) => {
    const found = refs.refs.find((ref) => ref.name === name || ref.ref === name);

    if (!found)
      throw new WorkflowControlError('invalid-request', `There's no branch called ${name}.`);

    return found.ref;
  });

// What the graph walks from: the refs asked for, or the scope's. Git's own ref sets go before
// --end-of-options, which takes everything after it for a name.
const tips = async (git: Git, refs: RefMap, { scope, ref, remotes }: Settings) => {
  if (ref !== undefined)
    return { sets: [], names: named(refs, typeof ref === 'string' ? [ref] : ref) };

  if (scope === 'all')
    return {
      sets: ['--branches', '--tags', ...(remotes ? ['--remotes'] : [])],
      names: refs.head ? ['HEAD'] : [],
    };

  const main = await defaultBranch(git.checkout);
  const local = main && refs.refs.find((entry) => entry.ref === `refs/heads/${main.name}`);

  const upstream = await git.run(
    ['rev-parse', '--symbolic-full-name', '--verify', '--quiet', '@{upstream}'],
    {
      timeout: 15_000,
    },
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

// The checked-out branch's commits since it left the default branch.
const ownCommits = async (git: Git, refs: RefMap) => {
  const main = await defaultBranch(git.checkout);
  const current = refs.refs.find((ref) => ref.current);

  if (!main || !current || current.name === main.name) return new Set<string>();

  const listed = await git.run(
    ['rev-list', `--max-count=${OWN_LIMIT}`, 'HEAD', '--not', main.ref],
    {
      timeout: 15_000,
    },
  );

  return new Set(listed.ok ? listed.stdout.split('\n').filter(Boolean) : []);
};

const readCommits = async (
  git: Git,
  from: { sets: string[]; names: string[] },
  settings: Settings,
  offset: number,
) => {
  if (!from.sets.length && !from.names.length) return [];

  const order = settings.query
    ? ['--fixed-strings', '--regexp-ignore-case', `--grep=${settings.query}`]
    : ['--topo-order'];

  const output = await git.read([
    'log',
    '-z',
    `--format=${FIELDS}`,
    ...order,
    `--skip=${offset}`,
    `--max-count=${PAGE + 1}`,
    ...from.sets,
    '--end-of-options',
    ...from.names,
    '--',
  ]);

  return output
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [id, short, parents, name, email, date, subject] = record.split('\x1f');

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

/**
 * One page of history, newest first, laid out with lanes that carry on from the page before. The
 * first page needs no cursor; each page's `cursor` asks for the next.
 */
export const readGraph = async (git: Git, query: GitGraphQuery): Promise<GitGraphPage> => {
  const refs = await readRefs(git);
  const key = `${git.checkout}\0${refs.fingerprint}`;
  const known = query.cursor === undefined ? undefined : cursors.get(query.cursor);

  if (query.cursor !== undefined && known?.key !== key) throw restart();

  const settings: Settings = known?.settings ?? {
    scope: query.scope,
    lanes: query.lanes,
    ref: query.ref,
    remotes: query.remotes,
    query: query.query,
  };

  const offset = known?.offset ?? 0;

  if (query.cursor === undefined)
    void startCommitGraph(git).catch((error: unknown) => {
      logger.debug('No commit-graph check: {error}', { error });
    });

  const state: LaneState = structuredClone(known?.state ?? emptyLanes());

  const [commits, own] = await Promise.all([
    tips(git, refs, settings).then((from) => readCommits(git, from, settings, offset)),
    ownCommits(git, refs),
  ]);

  const page = commits.slice(0, PAGE);
  const pills = pillsByCommit(refs);

  const rows: GitGraphRow[] = page.map((commit) => {
    const laid = settings.query
      ? { lane: 0, color: GIT_LANE_COLORS[0], segments: [], hidden: 0 }
      : layOut(state, commit, settings.lanes);

    return { ...commit, pills: pills.get(commit.id) ?? [], ...laid, own: own.has(commit.id) };
  });

  const folded = rows.some((row) => row.hidden > 0);

  return {
    rows,
    lanes: Math.max(
      1,
      ...rows.flatMap((row) => [
        row.lane + 1,
        ...row.segments.map((segment) => Math.max(segment.from, segment.to) + 1),
      ]),
    ),
    overflow: folded ? settings.lanes - 1 : null,
    hidden: Math.max(0, ...rows.map((row) => row.hidden)),
    cursor: commits.length > PAGE ? keep({ key, settings, offset: offset + PAGE, state }) : null,
  };
};
