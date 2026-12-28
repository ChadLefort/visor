import { RequestError } from '@visor/shared/responses';
import { shellWord } from '@visor/shared/terminal/shell-quote';
import type { VmBroughtBack } from '@visor/shared/vms/vm-protocol';

import { actOnVm, findVm } from '~/server/vms/vm-cli';

import { fastForward, git, remoteOf, requireCommitted } from './worktree';

const NAMED_MAX = 3;

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

const commits = (count: number) => `${count} ${count === 1 ? 'commit' : 'commits'}`;

const listed = (names: readonly string[]) =>
  LIST.format(
    names.length > NAMED_MAX + 1
      ? [...names.slice(0, NAMED_MAX), `${names.length - NAMED_MAX} more`]
      : names,
  );

const countOf = async (path: string, range: readonly string[]) => {
  const { ok, stdout, stderr } = await git(path, ['rev-list', '--count', ...range]);

  if (!ok) throw new RequestError('unavailable', `Git couldn’t compare the VM’s work: ${stderr}`);

  return Number(stdout);
};

const linesOf = async (path: string, args: string[]) => {
  const { ok, stdout } = await git(path, args);

  return ok ? stdout.split('\n').filter(Boolean) : [];
};

const worktreeBranch = async (path: string) => {
  const directories = await linesOf(path, [
    'rev-parse',
    '--path-format=absolute',
    '--git-dir',
    '--git-common-dir',
  ]);

  if (new Set(directories).size < 2) return undefined;

  return (await linesOf(path, ['symbolic-ref', '--quiet', '--short', 'HEAD']))[0];
};

const bringToWorktree = async (path: string, remote: string) => {
  const branch = await worktreeBranch(path);
  const ref = `refs/remotes/${remote}/${branch}`;

  if (!branch || !(await linesOf(path, ['rev-parse', '--verify', '--quiet', ref])).length) return;

  const ahead = await countOf(path, [`HEAD..${ref}`]);

  if (!ahead) return;

  if (await countOf(path, [`${ref}..HEAD`])) {
    throw new RequestError(
      'invalid-request',
      `${branch} on this computer has commits the VM doesn’t, so Visor left it alone. The VM’s ${commits(ahead)} came as ${remote}/${branch}. To combine them, run git merge ${shellWord(`${remote}/${branch}`)} in ${path}.`,
    );
  }

  await requireCommitted(path);

  const { ok, stderr } = await fastForward(path, ref);

  if (!ok) {
    throw new RequestError(
      'unavailable',
      `Git couldn’t move ${branch} to the VM’s commits: ${stderr.trim()}`,
    );
  }

  return { branch, ahead };
};

// oxlint-disable-next-line visor/comments -- devvm's fetch also names branches that hold nothing new
/** The VM's branches with commits that no other branch on this computer has. */
const unmerged = async (path: string, remote: string) => {
  const names = await linesOf(path, [
    'for-each-ref',
    '--format=%(refname:lstrip=2)',
    `refs/remotes/${remote}/`,
  ]);

  const others = ['--not', '--branches', `--exclude=${remote}/*`, '--remotes'];
  const found: { name: string; count: number }[] = [];

  for (const name of names) {
    const count = await countOf(path, [`refs/remotes/${name}`, ...others]);

    if (count) found.push({ name, count });
  }

  return found;
};

export const bringBack = async (folder: string): Promise<VmBroughtBack> => {
  const vm = await findVm(folder);

  if (!vm) throw new RequestError('not-found', 'This VM was deleted.');

  if (!vm.clone) {
    throw new RequestError(
      'invalid-request',
      'This VM works on the files on this computer, so its commits are already here.',
    );
  }

  const { repos } = await actOnVm('fetch', folder);
  const remote = await remoteOf(folder, vm);

  if (!remote) {
    throw new RequestError('unavailable', `${folder} has no Git remote for its VM.`);
  }

  const moved = await bringToWorktree(folder, remote);
  const waiting = await unmerged(folder, remote);

  const came = new Set(
    repos.flatMap(({ branches }) => branches.map((name) => `${remote}/${name}`)),
  );

  const saved = repos.flatMap((repo) => repo.saved ?? []);
  const fresh = waiting.filter(({ name }) => came.has(name));

  const named = (branches: typeof waiting) =>
    listed(branches.map(({ name, count }) => `${name} (${commits(count)})`));

  const details = [
    ...(saved.length ? [`Stashes and commits on no branch are in ${listed(saved)}.`] : []),
    ...((moved || !fresh.length) && waiting.length
      ? [`Not in your own branches yet: ${named(waiting)}.`]
      : []),
    ...(waiting[0]
      ? [`To merge one, run git merge ${shellWord(waiting[0].name)} in ${folder}.`]
      : []),
  ];

  const detail = details.length ? { detail: details.join(' ') } : {};

  if (moved) {
    return { message: `Brought ${commits(moved.ahead)} back to ${moved.branch}`, ...detail };
  }

  if (fresh.length) return { message: `Brought back ${named(fresh)}`, ...detail };

  return {
    message: saved.length ? 'Brought back work on no branch' : 'Nothing new in the VM',
    ...detail,
  };
};
