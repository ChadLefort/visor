import { afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { commitGraphSettled, startCommitGraph } from './commit-graph';
import { readGraph } from './graph';
import { IDENTITY, makeRepo, removeRepos } from './repo.fixture';
import { gitIn } from './run';

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

// The graph's own reads start writes in the background, which a test here must not run into.
beforeEach(commitGraphSettled);

afterEach(async () => {
  await commitGraphSettled();
  await removeRepos();
});

const DAY_MS = 24 * 60 * 60 * 1000;

const graphFile = (path: string) => Bun.file(join(path, '.git/objects/info/commit-graph'));

test('a repository with no commit-graph gets one written, at most once a day', async () => {
  const { path } = await makeRepo();
  const git = gitIn(path);
  const now = Date.now();

  await startCommitGraph(git, now);
  expect(await graphFile(path).exists()).toBe(true);
  expect(await startCommitGraph(git, now)).toBeUndefined();

  await rm(join(path, '.git/objects/info/commit-graph'));
  expect(await startCommitGraph(git, now + DAY_MS / 2)).toBeUndefined();
  expect(await graphFile(path).exists()).toBe(false);

  await startCommitGraph(git, now + DAY_MS);
  expect(await graphFile(path).exists()).toBe(true);
});

test('only one commit-graph is written at a time', async () => {
  const [one, two] = await Promise.all([makeRepo(), makeRepo()]);
  const first = startCommitGraph(gitIn(one.path));
  const second = await startCommitGraph(gitIn(two.path));

  await first;
  expect(second).toBeUndefined();
  expect(await graphFile(one.path).exists()).toBe(true);
  expect(await graphFile(two.path).exists()).toBe(false);
});

test("the graph's first page starts the write and answers without waiting for it", async () => {
  const { path } = await makeRepo();

  const page = await readGraph(gitIn(path), {
    scope: 'all',
    lanes: 12,
    remotes: true,
    others: 'dim',
  });

  expect(page.rows.map(({ subject }) => subject)).toEqual(['First']);
  await eventually(() => graphFile(path).exists());
});
