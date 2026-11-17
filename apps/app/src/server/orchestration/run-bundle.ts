import { lstat, mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { BRANCH_NAME } from '@visor/shared/github';

import { json, securityHeaders } from '@/lib/http/response.server';
import { captureGit } from '@/server/processes/git';

const git = (args: readonly string[]) => captureGit(args, { stderr: 'pipe', timeout: 120_000 });

// The branch the repository's work merges into, as a ref to compare against and by its name here:
// origin's default, else a local main or master.
const defaultBranch = async (repository: string) => {
  const origin = await git([
    '-C',
    repository,
    'symbolic-ref',
    '--quiet',
    'refs/remotes/origin/HEAD',
  ]);

  if (origin.code === 0) {
    const ref = origin.stdout.trim();

    return { ref, name: ref.replace(/^refs\/remotes\/origin\//, '') };
  }

  for (const name of ['main', 'master']) {
    const local = await git([
      '-C',
      repository,
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/heads/${name}`,
    ]);

    if (local.code === 0) return { ref: `refs/heads/${name}`, name };
  }

  return undefined;
};

// Where the branch left its default, so the bundle holds only the run's own commits.
const mergeBase = async (repository: string, branch: string) => {
  const base = await defaultBranch(repository);

  const found =
    base && (await git(['-C', repository, 'merge-base', `refs/heads/${branch}`, base.ref]));

  return found && found.code === 0 ? found.stdout.trim() : undefined;
};

const BUNDLE_PREFIX = 'visor-run-';
const STALE_MS = 60 * 60_000;

// Folders a transfer cut short by a restart left behind: no transfer lasts an hour.
// Only this account's: a shared temp folder holds other people's, which aren't Visor's to touch.
// A folder that won't go is left for the next sweep; it never stops a bundle being sent.
const sweepStale = async (root: string) => {
  const names = await readdir(root).catch(() => []);
  const uid = process.getuid?.();

  for (const name of names.filter((each) => each.startsWith(BUNDLE_PREFIX))) {
    const folder = join(root, name);

    // The entry itself, so a link to someone else's folder reads as the link, never its target.
    const old = await lstat(folder).then(
      (found) => (uid === undefined || found.uid === uid) && Date.now() - found.mtimeMs > STALE_MS,
      () => false,
    );

    if (old) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
};

// The file goes once its last byte is read, or the reader gives up, so a cut transfer leaves
// nothing behind and the reply never points at a file already gone.
const streamThenRemove = (folder: string, path: string) => {
  const reader = Bun.file(path).stream().getReader();
  const remove = () => rm(folder, { recursive: true, force: true });

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const read = await reader.read().catch(async (error: unknown) => {
        await remove();

        throw error;
      });

      if (!read.done) return controller.enqueue(read.value);

      controller.close();
      await remove();
    },
    cancel: async (reason) => {
      await reader.cancel(reason).catch(() => undefined);
      await remove();
    },
  });
};

// Whether the branch has commits past `base`, the point it left its default branch.
const hasCommitsPast = async (repository: string, branch: string, base: string) => {
  const counted = await git([
    '-C',
    repository,
    'rev-list',
    '--count',
    `${base}..refs/heads/${branch}`,
  ]);

  return counted.code !== 0 || counted.stdout.trim() !== '0';
};

const NOTHING = Symbol('nothing to send');

// Where the bundle starts: past the branch's base, the whole branch when asked or when it has no
// base, or nothing at all for a missing branch or one with no commits past its base.
const bundleBase = async (repository: string, branch: string, full: boolean) => {
  const tip = await git([
    '-C',
    repository,
    'rev-parse',
    '--verify',
    '--quiet',
    `refs/heads/${branch}^{commit}`,
  ]);

  if (tip.code !== 0) return NOTHING;

  const base = full ? undefined : await mergeBase(repository, branch);

  return base && !(await hasCommitsPast(repository, branch, base)) ? NOTHING : base;
};

/**
 * A run's branch as a Git bundle: its commits past where it left its default branch, or its whole
 * history when asked. Only a branch proven to have nothing past that point, or no branch at all,
 * answers with no content; a bundle Git fails to make is an error, never "nothing".
 */
export const bundleReply = async (
  repository: string,
  branch: string,
  full: boolean,
  temp: string,
) => {
  const base = await bundleBase(repository, branch, full);

  if (base === NOTHING) return new Response(null, { status: 204, headers: securityHeaders() });

  await sweepStale(temp);

  const folder = await mkdtemp(join(temp, `${BUNDLE_PREFIX}bundle-`));
  const path = join(folder, 'run.bundle');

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

    return json(500, { error: "Git couldn't bundle the run's branch. Visor tries again." });
  }

  return new Response(streamThenRemove(folder, path), {
    headers: { ...securityHeaders(), 'Content-Type': 'application/octet-stream' },
  });
};

type Landing = { landed: string } | { refused: string } | { thin: true };

// Where the bundle may land: a new branch that passes the branch rules and isn't the default. One
// already at the bundle's tip is this same landing done before, as by a rerun after a restart;
// any other branch by that name is refused.
const destination = async (
  repository: string,
  local: string,
  tip: string,
): Promise<Landing | undefined> => {
  const format = await git(['check-ref-format', '--branch', local]);

  if (!BRANCH_NAME.test(local) || format.code !== 0)
    return { refused: `${local} isn't a branch name Visor takes.` };

  if (local === (await defaultBranch(repository))?.name)
    return { refused: `${local} is the default branch, which a run's work never lands on.` };

  const exists = await git([
    '-C',
    repository,
    'rev-parse',
    '--verify',
    '--quiet',
    `refs/heads/${local}^{commit}`,
  ]);

  if (exists.code !== 0) return undefined;

  return exists.stdout.trim() === tip
    ? { landed: local }
    : { refused: `${local} already exists here, so the bundle won't land on it.` };
};

// The commit the bundle's one branch points at, when it holds exactly the branch asked for under a
// name the rules take.
const bundleTip = async (
  repository: string,
  file: string,
  branch: string,
): Promise<{ tip: string } | { refused: string }> => {
  const heads = await git(['-C', repository, 'bundle', 'list-heads', file]);

  const refs = heads.stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([sha]) => sha);

  if (heads.code !== 0 || refs.length !== 1 || refs[0]?.[1] !== `refs/heads/${branch}`)
    return { refused: "The bundle holds something other than the run's branch." };

  const format = await git(['check-ref-format', '--branch', branch]);

  return BRANCH_NAME.test(branch) && format.code === 0
    ? { tip: refs[0]?.[0] ?? '' }
    : { refused: `${branch} isn't a branch name Visor takes.` };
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

  const contents = await bundleTip(repository, file, branch);

  if ('refused' in contents) return contents;

  const settled = await destination(repository, local, contents.tip);

  if (settled) return settled;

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

/**
 * Fetches a run's branch as a bundle into `temp` and lands it: the bundle cut against the branch's
 * base first, then the whole branch when this repository lacks that base. `empty` when there was
 * nothing past the base, `nothing` when the whole branch came empty, and `thin` when even that
 * one lacked a base.
 */
export const fetchThenLand = async (
  temp: string,
  prefix: string,
  fetch: (full: boolean, file: string) => Promise<boolean>,
  target: { repository: string; branch: string; local: string },
) => {
  const folder = await mkdtemp(join(temp, prefix));
  const file = join(folder, 'run.bundle');

  try {
    for (const full of [false, true]) {
      if (!(await fetch(full, file)))
        return full ? { nothing: true as const } : { empty: true as const };

      const landing = await landBundle({ ...target, file });

      if (!('thin' in landing)) return landing;
    }

    return { thin: true as const };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};
