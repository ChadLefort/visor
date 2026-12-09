import { afterEach, expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { createCommitGraph } from './commit-graph';
import { createGraphReader } from './graph';
import { writeHistory } from './history.fixture';
import { commitIn, gitAt, makeRepo, removeRepos, setGitIdentity } from './repo.fixture';
import { gitIn } from './run';

setGitIdentity();

const commitGraph = createCommitGraph();
const readGraph = createGraphReader(commitGraph);

afterEach(commitGraph.settled);

afterEach(removeRepos);

type Page = Awaited<ReturnType<typeof readGraph>>;

type Row = Page['rows'][number];

const graphOf = (path: string, query: Partial<Parameters<typeof readGraph>[1]> = {}) =>
  readGraph(gitIn(path), { scope: 'all', lanes: 12, remotes: true, others: 'dim', ...query });

const allPages = async (path: string, lanes = 12) => {
  const pages: Page[] = [await graphOf(path, { lanes })];

  while (pages.at(-1)?.cursor) {
    pages.push(await graphOf(path, { lanes, cursor: pages.at(-1)?.cursor ?? '' }));
  }

  return pages;
};

const edges = (row: Row, half: 'top' | 'bottom') =>
  [
    ...new Set(
      row.segments.filter((s) => s.half === half).map((s) => (half === 'top' ? s.from : s.to)),
    ),
  ].toSorted((a, b) => a - b);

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

  for (const [at, row] of rows.slice(1).entries()) {
    expect([at, edges(row, 'top')]).toEqual([at, edges(rows[at], 'bottom')]);
  }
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

  for (const [at, row] of page.rows.slice(1).entries()) {
    expect([at, edges(row, 'top')]).toEqual([at, edges(page.rows[at], 'bottom')]);
  }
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

test('focused branches alone, or remotes left out, narrow the graph', async () => {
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

  expect(await subjects({ focus: 'side', others: 'hide' })).toEqual([
    'Side fix for the cake',
    'First',
  ]);
  expect(await subjects({ remotes: false })).not.toContain('Only on the remote');
  expect(await subjects({})).toContain('Only on the remote');
  await expect(graphOf(path, { focus: 'nowhere' })).rejects.toThrow(
    "There's no branch called nowhere",
  );
});

const authored = (path: string, message: string, author: string) =>
  gitAt(path, 'commit', '-q', '--allow-empty', `--author=${author}`, '-m', message);

test('a search finds commits by id prefix, author or message on any page, and leaves the rows as they were', async () => {
  const { root } = await makeRepo();
  const path = join(root, 'big');

  await mkdir(path);
  await writeHistory(path, { commits: 450, lines: 3, branches: 4, tags: 0, mergeEvery: 9 });
  authored(path, 'Turrets apologise for the cake', 'Doug Rattmann <doug@aperture.example>');

  const rows = (await allPages(path)).flatMap((page) => page.rows);
  const deep = rows.findIndex((row, index) => index > 300 && row.parents.length === 1);
  const plain = await graphOf(path);
  const byHash = await graphOf(path, { query: rows[deep].id.slice(0, 7).toUpperCase() });

  expect(byHash.rows).toEqual(plain.rows);
  expect(byHash.search?.matches).toContainEqual({ id: rows[deep].id, row: deep });
  expect(byHash.search?.matches.every(({ id, row }) => rows[row].id === id)).toBe(true);
  expect(plain.search).toBeNull();

  for (const query of ['rattmann', 'DOUG@APERTURE', 'apologise for']) {
    expect((await graphOf(path, { query })).search).toEqual({
      total: 1,
      matches: [{ id: rows[0].id, row: 0 }],
    });
  }

  expect((await graphOf(path, { query: 'cafe' })).search?.total).toBe(0);

  const page = await graphOf(path, { cursor: byHash.cursor ?? '' });

  expect(page.search).toBeNull();
});

test("an author filter fades other authors' commits, or hides them and leaves a list", async () => {
  const { path } = await makeRepo();

  authored(path, 'Bump the turret firmware', 'dependabot[bot] <bot@aperture.example>');
  authored(path, 'Bake the cake', 'Chell <chell@aperture.example>');
  authored(path, 'Eat the cake', 'Chella <chella@aperture.example>');
  gitAt(path, 'switch', '-q', '-c', 'side', 'HEAD~2');
  authored(path, 'Test the portal gun', 'Chell <chell@aperture.example>');

  const faded = await graphOf(path, { author: 'chell@aperture.example' });

  expect(Object.fromEntries(faded.rows.map((row) => [row.subject, row.dim]))).toEqual({
    'Test the portal gun': false,
    'Eat the cake': true,
    'Bake the cake': false,
    'Bump the turret firmware': true,
    First: true,
  });
  expect(faded.lanes).toBe(2);

  const hidden = await graphOf(path, {
    author: ['chell@aperture.example', 'bot@aperture.example'],
    others: 'hide',
  });

  expect(
    hidden.rows
      .map((row): [string, number, number, boolean] => [
        row.subject,
        row.lane,
        row.segments.length,
        row.dim,
      ])
      .toSorted(([a], [b]) => a.localeCompare(b)),
  ).toEqual([
    ['Bake the cake', 0, 0, false],
    ['Bump the turret firmware', 0, 0, false],
    ['Test the portal gun', 0, 0, false],
  ]);
});

test("a focused branch's history takes the leftmost lanes, and the rest fades", async () => {
  const { path } = await makeRepo();

  gitAt(path, 'switch', '-q', '-c', 'side');
  await commitIn(path, 'Side one', { 'side.txt': '1\n' });
  await commitIn(path, 'Side two', { 'side.txt': '2\n' });
  gitAt(path, 'switch', '-q', 'main');
  await commitIn(path, 'Main one', { 'main.txt': '1\n' });
  await commitIn(path, 'Main two', { 'main.txt': '2\n' });

  const lanes = async (query: Partial<Parameters<typeof readGraph>[1]>) =>
    (await graphOf(path, query)).rows.map((row) => [row.subject, row.lane, row.dim]);

  expect(await lanes({})).toEqual([
    ['Main two', 0, false],
    ['Main one', 0, false],
    ['Side two', 1, false],
    ['Side one', 1, false],
    ['First', 0, false],
  ]);
  expect(await lanes({ focus: 'side' })).toEqual([
    ['Main two', 1, true],
    ['Main one', 1, true],
    ['Side two', 0, false],
    ['Side one', 0, false],
    ['First', 0, false],
  ]);
});

test('focusing HEAD works on a detached HEAD, hiding or dimming other branches', async () => {
  const { path } = await makeRepo();

  gitAt(path, 'switch', '-q', '-c', 'side');
  await commitIn(path, 'Side work', { 'side.txt': '1\n' });
  gitAt(path, 'switch', '-q', 'main');
  await commitIn(path, 'Main work', { 'main.txt': '1\n' });
  gitAt(path, 'checkout', '-q', '--detach', 'side');
  await commitIn(path, 'Detached work', { 'detached.txt': '1\n' });

  const hidden = await graphOf(path, { focus: ['HEAD'], others: 'hide' });

  expect(hidden.rows.map((row) => row.subject)).toEqual(['Detached work', 'Side work', 'First']);

  const dimmed = await graphOf(path, { focus: ['HEAD'], others: 'dim' });

  expect(Object.fromEntries(dimmed.rows.map((row) => [row.subject, row.dim]))).toEqual({
    'Detached work': false,
    'Main work': true,
    'Side work': false,
    First: false,
  });
});
