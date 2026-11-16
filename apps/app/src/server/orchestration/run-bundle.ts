import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BRANCH_NAME } from '@visor/shared/github';

import { securityHeaders } from '@/lib/http/response.server';
import { captureGit } from '@/server/processes/git';

const git = (args: readonly string[]) => captureGit(args, { stderr: 'pipe', timeout: 120_000 });

// The branch the repository's work merges into: origin's default, else a local main or master.
const defaultBranch = async (repository: string) => {
  const origin = await git([
    '-C',
    repository,
    'symbolic-ref',
    '--quiet',
    'refs/remotes/origin/HEAD',
  ]);

  if (origin.code === 0) return origin.stdout.trim();

  for (const name of ['main', 'master']) {
    const local = await git([
      '-C',
      repository,
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/heads/${name}`,
    ]);

    if (local.code === 0) return `refs/heads/${name}`;
  }

  return undefined;
};

// Where the branch left its default, so the bundle holds only the run's own commits.
const mergeBase = async (repository: string, branch: string) => {
  const base = await defaultBranch(repository);
  const found = base && (await git(['-C', repository, 'merge-base', `refs/heads/${branch}`, base]));

  return found && found.code === 0 ? found.stdout.trim() : undefined;
};

// The file goes once its last byte is read, so the reply never points at a file already gone.
const streamThenRemove = (folder: string, path: string) =>
  Bun.file(path)
    .stream()
    .pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        flush: () => rm(folder, { recursive: true, force: true }),
      }),
    );

/**
 * A run's branch as a Git bundle: its commits past where it left its default branch, or its whole
 * history when asked. A branch with nothing past that point answers with no content.
 */
export const bundleReply = async (repository: string, branch: string, full: boolean) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-run-bundle-'));
  const path = join(folder, 'run.bundle');
  const base = full ? undefined : await mergeBase(repository, branch);

  const made = await git([
    '-C',
    repository,
    'bundle',
    'create',
    path,
    `refs/heads/${branch}`,
    ...(base ? [`^${base}`] : []),
  ]);

  if (made.code !== 0) {
    await rm(folder, { recursive: true, force: true });

    return new Response(null, { status: 204, headers: securityHeaders() });
  }

  return new Response(streamThenRemove(folder, path), {
    headers: { ...securityHeaders(), 'Content-Type': 'application/octet-stream' },
  });
};

type Landing = { landed: string } | { refused: string } | { thin: true };

// What the bundle may land as: a new branch that passes the branch rules, which no worktree has.
const destinationProblem = async (repository: string, local: string) => {
  const format = await git(['check-ref-format', '--branch', local]);

  if (!BRANCH_NAME.test(local) || format.code !== 0)
    return `${local} isn't a branch name Visor takes.`;

  const exists = await git([
    '-C',
    repository,
    'rev-parse',
    '--verify',
    '--quiet',
    `refs/heads/${local}`,
  ]);

  if (exists.code === 0) return `${local} already exists here, so the bundle won't land on it.`;

  return `refs/heads/${local}` === (await defaultBranch(repository))
    ? `${local} is the default branch, which a run's work never lands on.`
    : undefined;
};

// The bundle holds exactly the one branch it was asked for, under a name the rules take.
const contentsProblem = async (repository: string, file: string, branch: string) => {
  const heads = await git(['-C', repository, 'bundle', 'list-heads', file]);

  const refs = heads.stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/)[1])
    .filter(Boolean);

  if (heads.code !== 0 || refs.length !== 1 || refs[0] !== `refs/heads/${branch}`)
    return "The bundle holds something other than the run's branch.";

  const format = await git(['check-ref-format', '--branch', branch]);

  return BRANCH_NAME.test(branch) && format.code === 0
    ? undefined
    : `${branch} isn't a branch name Visor takes.`;
};

/**
 * Lands a run's branch from another instance as a new branch here, treating the bundle as
 * untrusted: it has to verify, hold exactly that branch, and land on a new name no worktree holds,
 * with every object checked. A bundle whose base this repository lacks asks for the full one.
 */
export const landBundle = async ({
  repository,
  file,
  branch,
  local,
}: {
  repository: string;
  file: string;
  branch: string;
  local: string;
}): Promise<Landing> => {
  const verified = await git(['-C', repository, 'bundle', 'verify', file]);

  if (verified.code !== 0)
    return /lacks these prerequisite|prerequisite commits/i.test(verified.stderr)
      ? { thin: true }
      : { refused: "The run's branch didn't arrive whole." };

  const problem =
    (await contentsProblem(repository, file, branch)) ??
    (await destinationProblem(repository, local));

  if (problem) return { refused: problem };

  const fetched = await git([
    '-C',
    repository,
    '-c',
    'transfer.fsckObjects=true',
    'fetch',
    '--no-tags',
    '--no-write-fetch-head',
    file,
    '--',
    `refs/heads/${branch}:refs/heads/${local}`,
  ]);

  return fetched.code === 0
    ? { landed: local }
    : { refused: "The run's branch didn't pass Git's checks." };
};
