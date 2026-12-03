// oxlint-disable-next-line visor/comments
// Builds a repository the size the Git panel is designed for and times its answers on it:
// `bun run bench:git <empty directory>`. The repository is never committed.
import { mkdir, readdir } from 'node:fs/promises';

import { readGraph } from '~/server/git/graph';
import { writeHistory } from '~/server/git/history.fixture';
import { readRefs, refsPage } from '~/server/git/refs';
import { gitIn } from '~/server/git/run';
import { readStatus } from '~/server/git/status';

const SHAPE = { commits: 100_000, lines: 80, branches: 2000, tags: 200, mergeEvery: 7 };

const time = async <T>(name: string, run: () => Promise<T>) => {
  const started = performance.now();
  const value = await run();

  console.log(`${name.padEnd(44)} ${(performance.now() - started).toFixed(0).padStart(6)} ms`);

  return value;
};

const timeAll = async (path: string, label: string) => {
  const git = gitIn(path);
  const query = { scope: 'all', lanes: 12, remotes: true, others: 'dim' } as const;

  console.log(`\n${label}`);
  await time('status', () => readStatus(git, []));

  const first = await time('graph, first page', () => readGraph(git, query));

  await time('graph, first page and a message search', () =>
    readGraph(git, { ...query, query: 'merge' }),
  );
  await time('graph, first page and a SHA search', () =>
    readGraph(git, { ...query, query: first.rows[0]?.short ?? 'abcd' }),
  );
  let page = first;
  let widest = Math.max(...first.rows.map((row) => row.hidden));

  for (let at = 2; at <= 100 && page.cursor; at++) {
    const cursor = page.cursor;

    page = await ([2, 50, 100].includes(at)
      ? time(`graph, page ${at}`, () => readGraph(git, { ...query, cursor }))
      : readGraph(git, { ...query, cursor }));
    widest = Math.max(widest, page.hidden);
  }

  console.log(`lanes folded past 12 on one row, most          ${widest}`);

  const refs = await time('refs, all 2,200', () => readRefs(git));

  await time('refs page, searching "feature-19"', () =>
    refsPage(git, refs, { kind: 'branch', query: 'feature-19' }),
  );
};

const [path] = process.argv.slice(2);

if (!path) throw new Error('Name an empty directory to build the repository in.');

await mkdir(path, { recursive: true });

if ((await readdir(path)).length) throw new Error(`${path} isn't empty.`);

await time(`build ${SHAPE.commits.toLocaleString()} commits`, () => writeHistory(path, SHAPE));
await timeAll(path, 'Without a commit-graph file');
Bun.spawnSync(['git', '-C', path, 'commit-graph', 'write', '--reachable']);
await timeAll(path, 'With a commit-graph file, as git gc writes');
