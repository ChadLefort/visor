import { access } from 'node:fs/promises';

import { getLogger } from '@logtape/logtape';

import type { Git } from './run';

const logger = getLogger(['visor', 'git', 'commit-graph']);

const DAY_MS = 24 * 60 * 60 * 1000;
const WRITE_TIMEOUT_MS = 30 * 60 * 1000;

/** When each repository, by its common Git folder, last had a commit-graph write started. */
const started = new Map<string, number>();
let writing: Promise<void> | undefined;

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
  else
    logger.debug('No commit-graph for {repository}: {error}', { repository, error: result.stderr });
};

/** The write under way, if one is, for whatever must wait until none is. */
export const commitGraphSettled = () => writing ?? Promise.resolve();

/**
 * Starts writing the checkout's repository a commit-graph, which Git reads history from far faster,
 * when it has none: at most once a day for each repository, and one at a time. It changes no
 * history, and the graph reads on without it meanwhile. Gives the write, when one started.
 */
export const startCommitGraph = async (git: Git, now = Date.now()) => {
  if (writing) return undefined;

  const [repository, single, chain] = await Promise.all([
    gitPath(git, '.'),
    gitPath(git, 'objects/info/commit-graph'),
    gitPath(git, 'objects/info/commit-graphs/commit-graph-chain'),
  ]);

  const present = (await exists(single)) || (await exists(chain));

  // Nothing may wait between this check and taking the slot, or two starts could both write.
  if (writing || present || now - (started.get(repository) ?? -Infinity) < DAY_MS) return undefined;

  started.set(repository, now);

  const done = write(git, repository).finally(() => {
    writing = undefined;
  });

  writing = done;

  return done;
};
