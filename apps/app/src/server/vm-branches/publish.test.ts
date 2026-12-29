import { afterEach, expect, it } from 'bun:test';
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';

import { commitIn, gitAt, writeIn } from '~/server/git/repo.fixture';

import { BRANCH, closeBranches, openBranches, PULL } from './branches.fixture';

afterEach(closeBranches);

type World = Awaited<ReturnType<typeof openBranches>>;

const stranger = async ({ root, github }: World, from: string) => {
  const path = join(root, `stranger-${crypto.randomUUID()}`);

  gitAt(root, 'clone', '-q', github, path);

  if (from !== 'main') gitAt(path, 'checkout', '-q', from);

  return path;
};

it('publishes the commits here and on GitHub, and answers the same when asked again', async () => {
  const world = await openBranches({ workflow: { pullRequests: { draft: true } } });
  const { project, github, onGithub, tipOf, commit, granted, publish } = world;
  const first = await commit('Remember', { 'a.ts': '2\n' });

  expect(await publish()).toEqual({ pull: PULL, commit: first });
  expect([tipOf(project), tipOf(github)]).toEqual([first, first]);
  expect((await granted()).branches).toEqual([{ name: BRANCH, tip: first, pull: PULL }]);
  expect(onGithub.changes).toEqual([
    {
      method: 'POST',
      path: 'repos/acme/shop/pulls',
      body: {
        title: 'The cart remembers',
        body: 'It forgot.',
        head: BRANCH,
        base: 'main',
        draft: true,
      },
    },
  ]);

  expect(await publish()).toEqual({ pull: PULL, commit: first });
  expect(onGithub.changes).toHaveLength(1);

  const second = await commit('More', { 'a.ts': '3\n' });

  expect(await publish({ title: 'It remembers' })).toEqual({ pull: PULL, commit: second });
  expect([tipOf(project), tipOf(github)]).toEqual([second, second]);
  expect(onGithub.changes.at(-1)).toEqual({
    method: 'PATCH',
    path: 'repos/acme/shop/pulls/7',
    body: { title: 'It remembers' },
  });
});

it('keeps the description a pull request has when published again without one', async () => {
  const { onGithub, commit, publish } = await openBranches();

  await commit('Remember', { 'a.ts': '2\n' });
  await publish();
  await commit('More', { 'a.ts': '3\n' });
  await publish({ title: 'It remembers', body: undefined });
  expect(onGithub.pulls).toMatchObject([{ title: 'It remembers', body: 'It forgot.' }]);

  await publish({ title: 'It remembers', body: '' });
  expect(onGithub.pulls).toMatchObject([{ body: '' }]);
});

it('runs no hook of the project or its config', async () => {
  const world = await openBranches();
  const { root, project, github, tipOf, commit, publish } = world;
  const ran = join(root, 'hook-ran');

  for (const hook of ['pre-push', 'reference-transaction', 'post-checkout']) {
    const path = join(project, '.git', 'hooks', hook);

    await writeIn(project, `.git/hooks/${hook}`, `#!/bin/sh\ntouch '${ran}'\nexit 1\n`);
    await chmod(path, 0o755);
  }

  gitAt(project, 'config', 'hook.project.event', 'reference-transaction');
  gitAt(project, 'config', 'hook.project.command', `touch '${ran}'`);

  const tip = await commit('Remember', { 'a.ts': '2\n' });

  await publish();
  expect([tipOf(project), tipOf(github)]).toEqual([tip, tip]);
  expect(await Bun.file(ran).exists()).toBe(false);
});

it('replaces what it pushed after a rebase, and never what somebody else did', async () => {
  const world = await openBranches();
  const { there, project, github, tipOf, commit, publish } = world;

  await commit('Remember', { 'a.ts': '2\n' });
  await publish();
  gitAt(there, 'commit', '-q', '--amend', '-m', 'Rewritten');

  const { commit: rewritten } = await publish();

  expect([tipOf(project), tipOf(github)]).toEqual([rewritten, rewritten]);

  const other = await stranger(world, BRANCH);
  const theirs = await commitIn(other, 'Theirs', { 'b.ts': '1\n' });

  gitAt(other, 'push', '-q', 'origin', BRANCH);
  await commit('Again', { 'a.ts': '4\n' });
  await expect(publish()).rejects.toThrow('has commits Visor didn’t put there');
  expect(tipOf(github)).toBe(theirs);
});

it('never replaces a GitHub branch because a VM brought its commit back first', async () => {
  const world = await openBranches();
  const { there, github, tipOf, commit, bringBack, publish } = world;
  const other = await stranger(world, 'main');

  gitAt(other, 'checkout', '-q', '-b', BRANCH);

  const theirs = await commitIn(other, 'Theirs', { 'b.ts': '1\n' });

  gitAt(other, 'push', '-q', 'origin', BRANCH);
  gitAt(there, 'fetch', '-q', github, BRANCH);
  gitAt(there, 'reset', '-q', '--hard', theirs);
  await bringBack();
  await commit('Mine', { 'b.ts': '2\n' });

  await expect(publish()).rejects.toThrow('has commits Visor didn’t put there');
  expect(tipOf(github)).toBe(theirs);
});

it('finds the pull request again when it stopped before saving it', async () => {
  const { there, github, onGithub, tipOf, commit, publish } = await openBranches();

  await commit('Remember', { 'a.ts': '2\n' });
  onGithub.state.failsAfter = true;
  await expect(publish()).rejects.toThrow('GitHub didn');
  onGithub.state.failsAfter = false;
  gitAt(there, 'commit', '-q', '--amend', '-m', 'Rewritten');

  const answer = await publish();

  expect(answer.pull).toBe(PULL);
  expect(tipOf(github)).toBe(answer.commit);
  expect(onGithub.pulls).toHaveLength(1);
});

it.each(['PROJ-1-Mine', 'PROJ-1-mine', 'PROJ-1-theirs'])(
  'takes no name that a branch the owner has here or on GitHub: %s',
  async (name) => {
    const { there, project, github, onGithub, tipOf, commit, publish } = await openBranches();
    const main = tipOf(project, 'main');

    gitAt(project, 'branch', 'PROJ-1-Mine');
    gitAt(github, 'branch', 'PROJ-1-theirs', 'main');
    await commit('Remember', { 'a.ts': '2\n' });
    gitAt(there, 'branch', '-m', name);
    await expect(publish()).rejects.toThrow(/already has a branch|Visor didn’t put there/);

    expect(tipOf(project, 'PROJ-1-Mine')).toBe(main);
    expect(tipOf(github, 'PROJ-1-theirs')).toBe(main);
    expect(tipOf(project, 'PROJ-1-theirs')).toBe('');
    expect(onGithub.changes).toEqual([]);
  },
);

it('publishes no branch of the owner that the VM got with its copy', async () => {
  const { there, project, github, onGithub, tipOf, publish } = await openBranches();
  const mine = await commitIn(project, 'Mine', { 'b.ts': '1\n' });

  gitAt(project, 'branch', 'PROJ-1-mine');
  gitAt(there, 'fetch', '-q', project, 'PROJ-1-mine');
  gitAt(there, 'branch', 'PROJ-1-mine', mine);

  await expect(publish({ branch: 'PROJ-1-mine', commit: mine })).rejects.toThrow(
    'already has a branch',
  );
  expect(tipOf(github, 'PROJ-1-mine')).toBe('');
  expect(onGithub.changes).toEqual([]);
});

it('publishes only the commit the VM’s branch is at, to the repository of the grant', async () => {
  const world = await openBranches();
  const { project, github, there, tipOf, commit, publish } = world;

  const tip = await commit('Remember', { 'a.ts': '2\n' });

  await expect(publish({ commit: gitAt(there, 'rev-parse', 'HEAD~1') })).rejects.toThrow(
    'any more',
  );
  await expect(publish({ commit: 'f'.repeat(40) })).rejects.toThrow('any more');

  const refusesOrigin = () =>
    expect(publish()).rejects.toThrow('one GitHub repository that origin');

  gitAt(project, 'remote', 'set-url', '--push', 'origin', 'git@github.com:evil/shop.git');
  await refusesOrigin();
  gitAt(project, 'remote', 'set-url', '--push', 'origin', 'git@github.com:acme/shop.git');
  gitAt(project, 'remote', 'set-url', '--add', '--push', 'origin', 'git@github.com:evil/shop.git');
  await refusesOrigin();
  gitAt(project, 'config', '--unset-all', 'remote.origin.pushurl');

  world.vm.clone = false;
  await expect(publish()).rejects.toThrow('works on the owner’s own files');
  world.vm.clone = true;

  expect(tipOf(github)).toBe('');
  expect((await publish()).commit).toBe(tip);
});

it('pushes nothing to a merged pull request, and stacks one on another', async () => {
  const world = await openBranches();
  const { there, github, onGithub, tipOf, commit, publish } = world;
  const below = await commit('Remember', { 'a.ts': '2\n' });

  await publish();
  gitAt(there, 'checkout', '-q', '-b', 'PROJ-1-next');
  await commit('Next', { 'b.ts': '1\n' });
  await publish({ base: BRANCH });
  expect(onGithub.pulls.map(({ baseRefName }) => baseRefName)).toEqual(['main', BRANCH]);

  Object.assign(onGithub.pulls[0] ?? {}, { state: 'MERGED' });
  gitAt(there, 'checkout', '-q', BRANCH);
  await commit('Late', { 'a.ts': '3\n' });
  await expect(publish()).rejects.toThrow('isn’t open any more');
  expect(tipOf(github)).toBe(below);
});

it('tells the agent what GitHub said about a push, without the owner’s address', async () => {
  const world = await openBranches();
  const { github, commit, publish } = world;
  const hook = join(github, 'hooks', 'pre-receive');

  await writeIn(
    github,
    'hooks/pre-receive',
    '#!/bin/sh\necho "GH013: Signed commits only" >&2\nexit 1\n',
  );
  await chmod(hook, 0o755);
  await commit('Remember', { 'a.ts': '2\n' });

  const said = await publish().then(() => '', String);

  expect(said).toContain('GH013: Signed commits only');
  expect(said).not.toContain('git@');
});
