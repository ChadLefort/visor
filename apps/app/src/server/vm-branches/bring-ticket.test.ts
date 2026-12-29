import { afterEach, expect, it } from 'bun:test';

import { commitIn, gitAt } from '~/server/git/repo.fixture';

import { BRANCH, closeBranches, openBranches } from './branches.fixture';

afterEach(closeBranches);

const TASK = 'task-00000000-0000-4000-8000-000000000001';

it('brings a ticket’s branches back, again after new commits and a rebase', async () => {
  const { there, project, tipOf, commit, bringBack } = await openBranches();
  const main = tipOf(project, 'main');
  const first = await commit('Remember', { 'a.ts': '2\n' });

  gitAt(there, 'branch', 'PROJ-2-other');
  gitAt(there, 'branch', 'PROJ-10-other');
  await bringBack();
  expect(tipOf(project)).toBe(first);

  await commit('More', { 'b.ts': '1\n' });
  gitAt(there, 'reset', '-q', '--soft', 'main');
  gitAt(there, 'commit', '-q', '-m', 'Squashed');
  await bringBack();
  expect(tipOf(project)).toBe(gitAt(there, 'rev-parse', 'HEAD'));
  expect(gitAt(project, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe(
    `${BRANCH}\nmain`,
  );
  expect(tipOf(project, 'main')).toBe(main);
});

it('brings nothing back from a VM that shares your files, where the commits already are', async () => {
  const { vm, tipOf, project, commit, bringBack } = await openBranches();

  await commit('Remember', { 'a.ts': '2\n' });
  vm.clone = false;
  await bringBack();
  expect(tipOf(project)).toBe('');
});

it('leaves the branch alone once the owner has commits on it, or had it before', async () => {
  const { there, project, tipOf, commit, bringBack } = await openBranches();

  await commit('Remember', { 'a.ts': '2\n' });
  await bringBack();
  gitAt(project, 'checkout', '-q', BRANCH);

  const mine = await commitIn(project, 'Mine', { 'c.ts': '1\n' });

  gitAt(project, 'checkout', '-q', 'main');
  await commit('More', { 'b.ts': '1\n' });
  await expect(bringBack()).rejects.toThrow(`The VM’s commits are in devvm/${BRANCH}.`);
  expect(tipOf(project)).toBe(mine);

  gitAt(project, 'branch', 'PROJ-1-old');
  gitAt(there, 'checkout', '-q', '-b', 'PROJ-1-old');
  await commit('Old', { 'd.ts': '1\n' });
  await expect(bringBack()).rejects.toThrow('devvm/PROJ-1-old');
  expect(tipOf(project, 'PROJ-1-old')).toBe(tipOf(project, 'main'));
});

it('never moves a branch that is checked out here', async () => {
  const { root, project, tipOf, commit, bringBack } = await openBranches();
  const first = await commit('Remember', { 'a.ts': '2\n' });

  await bringBack();
  gitAt(project, 'worktree', 'add', '-q', `${root}/tree`, BRANCH);
  await commit('More', { 'b.ts': '1\n' });
  await expect(bringBack()).rejects.toThrow('left yours alone');
  expect(tipOf(project)).toBe(first);
  expect(gitAt(`${root}/tree`, 'status', '--porcelain')).toBe('');

  gitAt(project, 'worktree', 'remove', `${root}/tree`);
  await bringBack();
  expect(tipOf(project)).not.toBe(first);
});

it('brings the branch a task without a Jira key says it’s on, never the default one', async () => {
  const world = await openBranches({ key: TASK });
  const { there, project, tipOf, commit, bringBack } = world;
  const tip = await commit('Remember', { 'a.ts': '2\n' });

  gitAt(there, 'branch', 'master');
  await bringBack();
  expect(tipOf(project)).toBe('');

  for (const name of ['master', 'main', 'HEAD', '--force', '../main']) {
    world.claim(name);
    await bringBack();
  }

  expect(gitAt(project, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('main');

  world.claim(BRANCH);
  await bringBack();
  expect(tipOf(project)).toBe(tip);
});

it('leaves another ticket’s branch alone', async () => {
  const world = await openBranches();
  const { project, tipOf, commit, granted, grants, publish, bringBack, work } = world;

  await commit('Remember', { 'a.ts': '2\n' });
  await publish();

  const tip = await commit('More', { 'b.ts': '1\n' });

  await bringBack();

  await grants.give(TASK, await granted().then((grant) => ({ ...grant, branches: [] })));
  world.claim(BRANCH);
  await commit('Taken', { 'b.ts': '2\n' });

  const other = (await grants.all())[TASK];

  if (!other) throw new Error('The task has no grant.');

  await expect(work.bringBack(TASK, other)).rejects.toThrow(`devvm/${BRANCH}`);
  expect(tipOf(project)).toBe(tip);
});

it('sends the owner’s own default branch, or origin’s when there is none here', async () => {
  const { project, tipOf, asked, work } = await openBranches();
  const main = tipOf(project, 'main');

  await work.sendDefaultBranch(project, project);
  expect(await asked('send')).toEqual({ folder: project, from: 'main', branch: 'main' });

  gitAt(project, 'update-ref', 'refs/remotes/origin/trunk', main);
  gitAt(project, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  await work.sendDefaultBranch(project, project);
  expect(await asked('send')).toEqual({ folder: project, from: main, branch: 'trunk' });
});
