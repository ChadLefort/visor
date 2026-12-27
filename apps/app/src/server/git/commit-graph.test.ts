import { afterEach, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { createCommitGraph } from './commit-graph';
import { createGraphReader } from './graph';
import { makeRepo, removeRepos, setGitIdentity } from './repo.fixture';
import { gitIn } from './run';

setGitIdentity();

const commitGraph = createCommitGraph();

// oxlint-disable-next-line visor/comments -- git graph reads trigger background writes
// The graph's own reads start writes in the background, which the next test must not run into.
afterEach(async () => {
  await commitGraph.settled();
  await removeRepos();
});

const DAY_MS = 24 * 60 * 60 * 1000;

const graphFile = (path: string) => Bun.file(join(path, '.git/objects/info/commit-graph'));

test('a repository with no commit-graph gets one written, at most once a day', async () => {
  const { path } = await makeRepo();
  const git = gitIn(path);
  const now = Date.now();

  await commitGraph.start(git, now);
  expect(await graphFile(path).exists()).toBe(true);
  expect(await commitGraph.start(git, now)).toBeUndefined();

  await rm(join(path, '.git/objects/info/commit-graph'));
  expect(await commitGraph.start(git, now + DAY_MS / 2)).toBeUndefined();
  expect(await graphFile(path).exists()).toBe(false);

  await commitGraph.start(git, now + DAY_MS);
  expect(await graphFile(path).exists()).toBe(true);
});

test('only one commit-graph is written at a time', async () => {
  const [one, two] = await Promise.all([makeRepo(), makeRepo()]);
  const writing = Promise.withResolvers<void>();
  const written: string[] = [];

  const start = ({ path }: typeof one) => {
    const git = gitIn(path);

    return commitGraph.start({
      ...git,
      run: async (...args) => {
        written.push(path);
        await writing.promise;

        return git.run(...args);
      },
    });
  };

  const starts = [start(one), start(two)];

  await Promise.race(starts);
  writing.resolve();
  await Promise.all(starts);

  expect(written).toHaveLength(1);
});

test("the graph's first page starts the write and answers without waiting for it", async () => {
  const { path } = await makeRepo();

  const page = await createGraphReader(commitGraph)(gitIn(path), {
    scope: 'all',
    lanes: 12,
    remotes: true,
    others: 'dim',
  });

  expect(page.rows.map(({ subject }) => subject)).toEqual(['First']);
  await eventually(() => graphFile(path).exists());
});
