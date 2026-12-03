import { lstat, mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { BRANCH_NAME } from '@visor/shared/github/github';
import type { LinkedRunBundleRequest } from '@visor/shared/link/linked-runs';

import { json, securityHeaders } from '~/lib/http/response.server';
import { captureGit } from '~/server/processes/git';
import { defaultBranch } from '~/server/workspaces/git-policy';

const git = (args: readonly string[]) => captureGit(args, { stderr: 'pipe', timeout: 120_000 });

const mergeBase = async (repository: string, ref: string) => {
  const base = await defaultBranch(repository);

  const found = base && (await git(['-C', repository, 'merge-base', ref, base.ref]));

  return found && found.code === 0 ? found.stdout.trim() : undefined;
};

const BUNDLE_PREFIX = 'visor-run-';
const STALE_MS = 60 * 60_000;

// oxlint-disable-next-line visor/comments
// Directories a transfer cut short by a restart left behind: no transfer lasts an hour.
// Only this account's: a shared temp directory holds other people's, which aren't Visor's to touch.
// A directory that won't go is left for the next sweep; it never stops a bundle being sent.
const sweepStale = async (root: string) => {
  const names = await readdir(root).catch(() => []);
  const uid = process.getuid?.();

  for (const name of names.filter((each) => each.startsWith(BUNDLE_PREFIX))) {
    const directory = join(root, name);

    // oxlint-disable-next-line visor/comments
    // The entry itself, so a link to someone else's directory reads as the link, never its target.
    const old = await lstat(directory).then(
      (found) => (uid === undefined || found.uid === uid) && Date.now() - found.mtimeMs > STALE_MS,
      () => false,
    );

    if (old) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
};

// The file goes once its last byte is read, or the reader gives up, so a cut transfer leaves
// nothing behind and the reply never points at a file already gone.
const streamThenRemove = (directory: string, path: string) => {
  const reader = Bun.file(path).stream().getReader();
  const remove = () => rm(directory, { recursive: true, force: true });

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

const hasCommitsPast = async (repository: string, ref: string, base: string) => {
  const counted = await git(['-C', repository, 'rev-list', '--count', `${base}..${ref}`]);

  return counted.code !== 0 || counted.stdout.trim() !== '0';
};

const NOTHING = Symbol('nothing to send');

const bundleBase = async (repository: string, ref: string, full: boolean) => {
  const tip = await git(['-C', repository, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);

  if (tip.code !== 0) return NOTHING;

  const base = full ? undefined : await mergeBase(repository, ref);

  return base && !(await hasCommitsPast(repository, ref, base)) ? NOTHING : base;
};

export const bundleReply = async (repository: string, ref: string, full: boolean, temp: string) => {
  const base = await bundleBase(repository, ref, full);

  if (base === NOTHING) return new Response(null, { status: 204, headers: securityHeaders() });

  await sweepStale(temp);

  const directory = await mkdtemp(join(temp, `${BUNDLE_PREFIX}bundle-`));
  const path = join(directory, 'run.bundle');

  const made = await git([
    '-C',
    repository,
    'bundle',
    'create',
    path,
    ref,
    ...(base ? [`^${base}`] : []),
  ]);

  if (made.code !== 0) {
    await rm(directory, { recursive: true, force: true });

    return json(500, { error: "Git couldn't bundle the run's branch. Visor tries again." });
  }

  return new Response(streamThenRemove(directory, path), {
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

  if (!BRANCH_NAME.test(local) || format.code !== 0) {
    return { refused: `${local} isn't a branch name Visor takes.` };
  }

  if (local === (await defaultBranch(repository))?.name) {
    return { refused: `${local} is the default branch, which a run's work never lands on.` };
  }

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

const TRANSFER_REF = /^refs\/(?:heads|visor\/exec)\/(.+)$/;

export const execRef = (id: string) => `refs/visor/exec/${id}`;

const bundleTip = async (
  repository: string,
  file: string,
  ref: string,
): Promise<{ tip: string } | { refused: string }> => {
  const heads = await git(['-C', repository, 'bundle', 'list-heads', file]);

  const refs = heads.stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([sha]) => sha);

  if (heads.code !== 0 || refs.length !== 1 || refs[0]?.[1] !== ref) {
    return { refused: "The bundle holds something other than the run's branch." };
  }

  const name = TRANSFER_REF.exec(ref)?.[1];
  const format = await git(['check-ref-format', ref]);

  return name && BRANCH_NAME.test(name) && format.code === 0
    ? { tip: refs[0]?.[0] ?? '' }
    : { refused: `${name ?? ref} isn't a branch name Visor takes.` };
};

export const landBundle = async ({
  repository,
  file,
  ref,
  local,
}: {
  repository: string;
  file: string;
  ref: string;
  local: string;
}): Promise<Landing> => {
  const verified = await git(['-C', repository, 'bundle', 'verify', file]);

  if (verified.code !== 0) {
    return /lacks these prerequisite|prerequisite commits/i.test(verified.stderr)
      ? { thin: true }
      : { refused: "The run's branch didn't arrive whole." };
  }

  const contents = await bundleTip(repository, file, ref);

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
    `${ref}:refs/heads/${local}`,
  ]);

  return fetched.code === 0
    ? { landed: local }
    : { refused: "The run's branch didn't pass Git's checks." };
};

export type FetchBundle = (
  url: string,
  request: LinkedRunBundleRequest,
  dest: string,
) => Promise<boolean>;

export const fetchLanded = async (
  fetchBundle: FetchBundle,
  url: string,
  request: LinkedRunBundleRequest,
  landing: { repository: string; ref: string; local: string; temp: string },
): Promise<Landing | { empty: true } | { unsent: true }> => {
  const directory = await mkdtemp(join(landing.temp, `${BUNDLE_PREFIX}landing-`));
  const file = join(directory, 'run.bundle');

  try {
    for (const full of [false, true]) {
      if (!(await fetchBundle(url, full ? { ...request, full: true } : request, file))) {
        return full ? { unsent: true } : { empty: true };
      }

      const landed = await landBundle({ ...landing, file });

      if (!('thin' in landed)) return landed;
    }

    return { thin: true };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};
