import { access } from 'node:fs/promises';

import { getLogger } from '@logtape/logtape';

import type { Git } from './run';

const logger = getLogger(['visor', 'git', 'commit-graph']);

const DAY_MS = 24 * 60 * 60 * 1000;
const WRITE_TIMEOUT_MS = 30 * 60 * 1000;

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const gitPath = async (git: Git, path: string) =>
  (await git.read(['rev-parse', '--path-format=absolute', '--git-path', path])).trim();

const write = async (git: Git, repository: string) => {
  logger.debug('Writing a commit-graph for {repository}', { repository });

  const result = await git.run(['commit-graph', 'write', '--reachable', '--changed-paths'], {
    timeout: WRITE_TIMEOUT_MS,
  });

  if (result.ok) logger.debug('Wrote a commit-graph for {repository}', { repository });
  else {
    logger.debug('No commit-graph for {repository}: {error}', { repository, error: result.stderr });
  }
};

export const createCommitGraph = () => {
  const started = new Map<string, number>();
  let writing: Promise<void> | undefined;

  const start = async (git: Git, now = Date.now()) => {
    if (writing) return undefined;

    const [repository, single, chain] = await Promise.all([
      gitPath(git, '.'),
      gitPath(git, 'objects/info/commit-graph'),
      gitPath(git, 'objects/info/commit-graphs/commit-graph-chain'),
    ]);

    const present = (await exists(single)) || (await exists(chain));

    // Re-check synchronously after awaits so two concurrent starts can't both take the slot.
    if (writing || present || now - (started.get(repository) ?? -Infinity) < DAY_MS) {
      return undefined;
    }

    started.set(repository, now);

    const done = write(git, repository).finally(() => {
      writing = undefined;
    });

    writing = done;

    return done;
  };

  return { start, settled: () => writing ?? Promise.resolve() };
};

export type CommitGraph = ReturnType<typeof createCommitGraph>;

export const defaultCommitGraph = createCommitGraph();

export const startCommitGraph = defaultCommitGraph.start;
export const commitGraphSettled = defaultCommitGraph.settled;
