import { afterEach, expect, it } from 'bun:test';
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';

import { commitIn, gitAt, makeRepo, removeRepos, writeIn } from '~/server/git/repo.fixture';
import { putDevvmOnPath } from '~/server/vms/devvm.fixture';

import { discardVmWorktree, retireVmWorktree } from './worktree';

const { PATH, VISOR_CLI_PATH } = process.env;

afterEach(async () => {
  process.env.PATH = PATH;

  if (VISOR_CLI_PATH === undefined) delete process.env.VISOR_CLI_PATH;
  else process.env.VISOR_CLI_PATH = VISOR_CLI_PATH;

  await removeRepos();
});

const VM = {
  name: 'devvm-1',
  running: true,
  clone: true,
  network: '',
  image: '',
  desktop: false,
};

const setup = async ({ hasVm = false } = {}) => {
  const { root, path: project } = await makeRepo({ '.gitignore': 'dist\n', 'a.ts': '1\n' });
  const path = join(root, 'repo.worktrees', 'PROJ-1');
  const cli = join(root, 'visor');
  const asked = join(root, 'asked');

  await Bun.write(
    cli,
    `#!/bin/sh
cat > /dev/null
echo "$2" >> '${asked}'
case "$2" in
  list) echo '${JSON.stringify({ ok: true, result: hasVm ? [{ ...VM, folder: path }] : [] })}' ;;
  fetch) echo '{"ok":true,"result":{"repos":[],"branches":[]}}' ;;
  remove) echo '{"ok":true,"result":{"removed":true}}' ;;
esac
`,
  );
  await chmod(cli, 0o755);
  process.env.VISOR_CLI_PATH = cli;
  await putDevvmOnPath(root);
  gitAt(project, 'worktree', 'add', '-q', '-b', 'PROJ-1', path);

  return {
    path,
    made: { path, project, branch: 'PROJ-1', used: true },
    asked: async () =>
      (
        await Bun.file(asked)
          .text()
          .catch(() => '')
      )
        .split('\n')
        .filter(Boolean),
    branches: () => gitAt(project, 'branch', '--format=%(refname:short)').split('\n'),
    there: () => Bun.file(join(path, 'a.ts')).exists(),
  };
};

it('takes a worktree away with its VM, and what Git ignores in it', async () => {
  const { path, made, asked, branches, there } = await setup();

  await writeIn(path, 'dist/built.js', '1');
  await retireVmWorktree(made, { keepsWorktree: false });

  expect(await asked()).toEqual(['list', 'remove']);
  expect(await there()).toBe(false);
  expect(branches()).toEqual(['main']);
});

it('never deletes changes on this computer, nor the VM before them', async () => {
  const { path, made, asked, there } = await setup();

  await writeIn(path, 'notes.md', 'edited here');
  await expect(retireVmWorktree(made, { keepsWorktree: false })).rejects.toThrow(
    'aren’t committed',
  );
  await expect(discardVmWorktree(made)).rejects.toThrow('aren’t committed');

  expect(await asked()).not.toContain('remove');
  expect(await there()).toBe(true);
  expect(await Bun.file(join(path, 'notes.md')).text()).toBe('edited here');
});

it('keeps the VM while its commits can’t join the branch on this computer', async () => {
  const { path, made, asked, there } = await setup({ hasVm: true });

  gitAt(made.project, 'remote', 'add', 'devvm', `devvm-1:${path}`);
  await commitIn(path, 'In the VM', { 'vm.ts': '1\n' });
  gitAt(path, 'update-ref', 'refs/remotes/devvm/PROJ-1', 'HEAD');
  gitAt(path, 'reset', '-q', '--hard', 'main');
  await commitIn(path, 'Here', { 'here.ts': '1\n' });

  await expect(retireVmWorktree(made, { keepsWorktree: false })).rejects.toThrow(
    'They’re in devvm/PROJ-1',
  );
  expect(await asked()).not.toContain('remove');
  expect(await there()).toBe(true);
});

it('takes only the VM away when the worktree is still used here', async () => {
  const { path, made, asked, branches, there } = await setup();

  await commitIn(path, 'Second', { 'b.ts': '2\n' });
  await writeIn(path, 'notes.md', 'edited here');
  await retireVmWorktree(made, { keepsWorktree: true });

  expect(await asked()).toContain('remove');
  expect(await there()).toBe(true);
  expect(await Bun.file(join(path, 'notes.md')).text()).toBe('edited here');
  expect(branches()).toEqual(['PROJ-1', 'main']);
});
