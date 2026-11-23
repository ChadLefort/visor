import { afterEach, beforeAll, expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { GitGraphPage, GitGraphRow } from '@visor/shared/git';

import { commitGraphSettled } from './commit-graph';
import { readGraph } from './graph';
import { writeHistory } from './history.fixture';
import { commitIn, gitAt, IDENTITY, makeRepo, removeRepos } from './repo.fixture';
import { gitIn } from './run';

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterEach(commitGraphSettled);

afterEach(removeRepos);

const graphOf = (path: string, query: Partial<Parameters<typeof readGraph>[1]> = {}) =>
  readGraph(gitIn(path), { scope: 'all', lanes: 12, remotes: true, ...query });

const allPages = async (path: string, lanes = 12) => {
  const pages: GitGraphPage[] = [await graphOf(path, { lanes })];

  while (pages.at(-1)?.cursor)
    pages.push(await graphOf(path, { lanes, cursor: pages.at(-1)?.cursor ?? '' }));

  return pages;
};

// Where each row's lines leave its bottom edge, and where the next row's enter its top.
const edges = (row: GitGraphRow, half: 'top' | 'bottom') =>
  [
    ...new Set(
      row.segments.filter((s) => s.half === half).map((s) => (half === 'top' ? s.from : s.to)),
    ),
  ].toSorted();

test('lines run on from row to row and page to page, through 500 commits on 8 lines', async () => {
  const { root } = await makeRepo();
  const path = join(root, 'big');

  await mkdir(path);
  await writeHistory(path, { commits: 500, lines: 8, branches: 30, tags: 5, mergeEvery: 7 });

  const pages = await allPages(path);
  const rows = pages.flatMap((page) => page.rows);

  expect(pages.length).toBe(3);
  expect(rows.length).toBe(Number(gitAt(path, 'rev-list', '--count', '--all')));
  expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);

  for (const [at, row] of rows.slice(1).entries())
    expect([at, edges(row, 'top')]).toEqual([at, edges(rows[at], 'bottom')]);
});

test('lines past the cap fold into its last column, still continuous, and count what it holds', async () => {
  const { path } = await makeRepo();

  for (const name of ['b1', 'b2', 'b3']) {
    gitAt(path, 'switch', '-q', '-c', name, 'main');
    await commitIn(path, `Work on ${name}`, { [`${name}.txt`]: 'x\n' });
  }

  gitAt(path, 'switch', '-q', 'main');
  await commitIn(path, 'Main work', { 'main.txt': 'x\n' });
  gitAt(path, 'merge', '-q', '--no-edit', 'b1', 'b2', 'b3');

  const page = await graphOf(path, { lanes: 3 });

  expect(page.overflow).toBe(2);
  expect(page.lanes).toBe(3);
  expect(page.rows[0].hidden).toBe(2);
  expect(
    Math.max(
      ...page.rows.flatMap((row) => [row.lane, ...row.segments.map((s) => Math.max(s.from, s.to))]),
    ),
  ).toBe(2);

  for (const [at, row] of page.rows.slice(1).entries())
    expect([at, edges(row, 'top')]).toEqual([at, edges(page.rows[at], 'bottom')]);
});

test('a cursor from before a ref moved asks for the graph again', async () => {
  const { root } = await makeRepo();
  const path = join(root, 'big');

  await mkdir(path);
  await writeHistory(path, { commits: 250, lines: 2, branches: 0, tags: 0, mergeEvery: 10 });

  const first = await graphOf(path);

  await commitIn(path, 'Later', { 'later.txt': 'x\n' });

  await expect(graphOf(path, { cursor: first.cursor ?? '' })).rejects.toThrow(
    'Load the graph again',
  );
  await expect(graphOf(path, { cursor: 'made-up' })).rejects.toThrow('Load the graph again');
});

test("the branch's own commits are marked, and labels name HEAD, branches and tags", async () => {
  const { path } = await makeRepo();

  gitAt(path, 'tag', 'v1');
  gitAt(path, 'switch', '-q', '-c', 'feature');

  const own = await commitIn(path, 'Feature work', { 'feature.txt': 'x\n' });
  const page = await graphOf(path, { scope: 'branch' });

  expect(page.rows.map((row) => [row.subject, row.own])).toEqual([
    ['Feature work', true],
    ['First', false],
  ]);
  expect(page.rows[0].id).toBe(own);
  expect(page.rows[0].pills).toEqual([
    { kind: 'head', name: 'HEAD' },
    { kind: 'branch', name: 'feature', current: true },
  ]);
  expect(page.rows[1].pills).toEqual([
    { kind: 'branch', name: 'main' },
    { kind: 'tag', name: 'v1' },
  ]);
});

test('named branches, remotes left out and a message search each narrow the graph', async () => {
  const { root, path } = await makeRepo();

  gitAt(root, 'init', '-q', '--bare', join(root, 'origin.git'));
  gitAt(path, 'remote', 'add', 'origin', join(root, 'origin.git'));
  gitAt(path, 'switch', '-q', '-c', 'pushed');
  await commitIn(path, 'Only on the remote', { 'remote.txt': 'x\n' });
  gitAt(path, 'push', '-q', 'origin', 'pushed');
  gitAt(path, 'switch', '-q', 'main');
  gitAt(path, 'branch', '-q', '-D', 'pushed');
  gitAt(path, 'switch', '-q', '-c', 'side');
  await commitIn(path, 'Side fix for the cake', { 'side.txt': 'x\n' });
  gitAt(path, 'switch', '-q', 'main');
  await commitIn(path, 'Main work', { 'main.txt': 'x\n' });

  const subjects = async (query: Partial<Parameters<typeof readGraph>[1]>) =>
    (await graphOf(path, query)).rows.map((row) => row.subject);

  expect(await subjects({ ref: 'side' })).toEqual(['Side fix for the cake', 'First']);
  expect(await subjects({ remotes: false })).not.toContain('Only on the remote');
  expect(await subjects({})).toContain('Only on the remote');

  const found = await graphOf(path, { query: 'CAKE' });

  expect(found.rows.map((row) => [row.subject, row.segments.length])).toEqual([
    ['Side fix for the cake', 0],
  ]);
  await expect(graphOf(path, { ref: 'nowhere' })).rejects.toThrow(
    "There's no branch called nowhere",
  );
});
