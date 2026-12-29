import { afterEach, beforeEach, expect, it, mock, spyOn } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runVm } from '@visor/cli-shared/vms/cli';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { execa } from 'execa';

import type { VmPlan } from '../provider';
import { saveRouting } from '../proxy/proxy';
import { workspaceFiles } from '../workspace-files';
import { savedMode } from '../workspaces/saved-mode';
import { removeOwnCopy } from './own-copy';
import {
  expectOwnVm,
  finishVm,
  leaveGoneVm,
  openPorts,
  prepareVm,
  removeOwnVm,
  serveSupport,
  vmFolderOf,
  vmPlanOf,
  vmStateOf,
  worktreeShell,
} from './vm-workspace';

let root = '';
let worktree = '';

const script = async (name: string, lines: string[]) => {
  const path = join(root, 'bin', name);

  await writeFile(path, ['#!/bin/sh', ...lines, ''].join('\n'));
  await chmod(path, 0o755);
};

const vms = async () =>
  (await readFile(join(root, 'vms'), 'utf8')).split('\n').filter((line) => line.length > 0);

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'vm-workspace-')));
  worktree = join(root, 'trees', 'ticket');

  await mkdir(join(root, 'bin'));
  await writeFile(join(root, 'vms'), '');
  await execa('git', ['init', '--quiet', worktree]);

  const made = singleQuote(join(root, 'vms'));

  await script('devvm', [
    `echo "$*" >> ${singleQuote(join(root, 'calls'))}`,
    'case "$1" in',
    '  ls)',
    `    entries=$(sed 's/.*/{"name":"devvm-fake","folder":"&","status":"Running","image":"base"}/' ${made} | paste -sd, -)`,
    `    printf '{"vms":[%s]}' "$entries" ;;`,
    `  --here) pwd -P >> ${made} ;;`,
    `  secret) printf '{"secrets":[]}' ;;`,
    `  ports) echo '{"ports":"none"}' ;;`,
    `  rm) grep -vxF "$2" ${made} > ${made}.next; mv ${made}.next ${made} ;;`,
    'esac',
  ]);

  spyOn(Bun, 'which').mockImplementation((command) => join(root, 'bin', command));
});

afterEach(async () => {
  mock.restore();
  await rm(root, { recursive: true, force: true });
});

it("a worktree's own VM is made once and goes with it, even after devvm already removed it", async () => {
  await prepareVm({}, worktree);
  await prepareVm({}, worktree);

  expect(await vms()).toEqual([worktree]);
  expect(await savedMode(worktree)).toBe('vm');

  expect(await leaveGoneVm(worktree)).toBe(false);

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([]);

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([]);

  expect(await leaveGoneVm(worktree)).toBe(true);
  expect(await savedMode(worktree)).toBeUndefined();
});

it('an older worktree in a shared VM can move to this computer while that VM stays', async () => {
  const shared = join(root, 'trees');

  await writeFile(join(root, 'vms'), `${shared}\n`);
  await inSharedVm(shared);

  expect(await leaveGoneVm(worktree)).toBe(true);
  expect(await savedMode(worktree)).toBeUndefined();
  expect(await vms()).toEqual([shared]);
});

it.each([false, true])(
  "a worktree's commits skip the project's hooks only when its VM shares the folder (own copy: %p)",
  async (clone) => {
    const ran = join(root, 'ran');
    const hook = join(worktree, '.git', 'hooks', 'pre-commit');

    await mkdir(join(worktree, '.git', 'hooks'), { recursive: true });
    await writeFile(hook, `#!/bin/sh\ntouch ${singleQuote(ran)}\n`);
    await chmod(hook, 0o755);
    await saveRouting(worktree, 'ticket');
    await script('ssh', ['exit 0']);
    await prepareVm({}, worktree, { clone });

    const author = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];

    await execa('git', [...author, 'commit', '--quiet', '--allow-empty', '-m', 'fix'], {
      cwd: worktree,
    });

    expect(await Bun.file(ran).exists()).toBe(clone);
  },
);

it("Visor's own hooks stay in a VM's worktree, as the ones that don't run the project's", async () => {
  const hooks = join(root, 'profile', 'visor-hooks');
  const git = (...args: string[]) => execa('git', args, { cwd: worktree });
  const used = async () => (await git('config', 'core.hooksPath')).stdout;

  await git('config', 'extensions.worktreeConfig', 'true');
  await git('config', '--worktree', 'core.hooksPath', join(hooks, 'passing'));
  await prepareVm({}, worktree);
  expect(await used()).toBe(join(hooks, 'skipping'));

  await removeOwnVm(worktree);
  expect(await used()).toBe(join(hooks, 'passing'));
});

const inSharedVm = async (folder: string) =>
  writeFile((await workspaceFiles(worktree)).vm, JSON.stringify({ folder }));

it('an older worktree in a shared VM gets its hooks back once that VM is gone', async () => {
  const shared = join(root, 'trees');

  const used = () =>
    execa('git', ['config', 'core.hooksPath'], { cwd: worktree, reject: false }).then(
      ({ stdout }) => stdout,
    );

  await writeFile(join(root, 'vms'), `${shared}\n`);
  await inSharedVm(shared);
  await prepareVm({}, worktree);
  await removeOwnVm(worktree);
  expect(await used()).toBe('/dev/null');

  await writeFile(join(root, 'vms'), '');
  await removeOwnVm(worktree);
  expect(await used()).toBe('');
});

it('a repository that Git protection locks says to turn the protection on again', async () => {
  const config = join(worktree, '.git', 'config');

  await writeFile(`${config}.lock`, '');
  await expect(prepareVm({}, worktree)).rejects.toThrow('Then run `devvm git-protect on` there');
});

it('an older worktree stays in its shared VM when prepared again, and Remove leaves that alone', async () => {
  const shared = join(root, 'trees');

  await inSharedVm(shared);
  await expect(prepareVm({}, worktree)).rejects.toThrow('No VM belongs to');

  await writeFile(join(root, 'vms'), `${shared}\n`);
  await prepareVm({}, worktree);
  expect(await vmFolderOf(worktree)).toBe(shared);

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([shared]);
});

it('a failed install in the VM shows what the package manager said', async () => {
  await writeFile(join(worktree, 'package.json'), '{}');
  await writeFile(join(worktree, 'package-lock.json'), '{}');
  await script('ssh', ["echo 'npm error lock file is out of date' >&2", 'exit 1']);

  await expect(prepareVm({}, worktree)).rejects.toThrow(
    'npm ci failed:\nnpm error lock file is out of date',
  );
});

it('a worktree whose VM was made but never became ready still removes it', async () => {
  const made = singleQuote(join(root, 'vms'));

  await writeFile(
    join(root, 'bin', 'devvm-works'),
    await readFile(join(root, 'bin', 'devvm'), 'utf8'),
  );
  await chmod(join(root, 'bin', 'devvm-works'), 0o755);
  await script('devvm', [
    `[ "$1" = --here ] && { pwd -P >> ${made}; echo 'the VM never answered' >&2; exit 1; }`,
    'exec "$0-works" "$@"',
  ]);

  await expect(prepareVm({}, worktree)).rejects.toThrow('the VM never answered');
  expect(await vms()).toEqual([worktree]);

  await removeOwnVm(worktree);
  expect(await vms()).toEqual([]);
});

const failInstall = async () => {
  await writeFile(join(worktree, 'package.json'), '{}');
  await writeFile(join(worktree, 'package-lock.json'), '{}');
  await script('ssh', ['exit 1']);
};

const inVm = async () => {
  await script('sudo', ['shift', 'exec "$@"']);
  await script('ssh', [
    'for remote; do :; done',
    `remote=$(printf '%s' "$remote" | sed 's#/var/lib#${join(root, 'disk')}#g')`,
    `export PATH=${singleQuote(join(root, 'bin'))}:$PATH`,
    String.raw`exec bash -c "setsid() { [ \"\$1\" = -- ] && shift; \"\$@\"; }; export -f setsid; $remote"`,
  ]);
};

const written = async (name: string) =>
  (await readFile(join(root, name), 'utf8').catch(() => '')).split('\n').filter(Boolean);

const stack = (overrides: Partial<VmPlan> = {}) => {
  const log = singleQuote(join(root, 'log'));

  const plan: VmPlan = {
    layers: ['docker'],
    memory: 10,
    hosts: ['images.example.com'],
    env: { STACK: 'shop' },
    ports: ['auth'],
    support: ({ auth }) => ['sh', '-c', `echo "support ${auth ?? 'unpublished'}" >> ${log}`],
    restore: {
      dump: ['sh', '-c', 'echo "rows of $OWNER"'],
      env: { OWNER: 'ada' },
      load: ['sh', '-c', `cat >> ${log}`],
      source: 'your local database',
    },
    initialize: ['sh', '-c', `echo "set up $STACK" >> ${log}`],
    refresh: ['sh', '-c', `echo refreshed >> ${log}`],
    launches: () => [],
    ...overrides,
  };

  return { vm: () => plan };
};

it("a project's plan makes its VM and sets up its data once, and each start serves it at new ports", async () => {
  await inVm();

  const provider = stack();

  await prepareVm(provider, worktree);
  await prepareVm(provider, worktree);

  expect(await written('log')).toEqual(['support unpublished', 'rows of ada', 'set up shop']);

  const calls = await written('calls');

  expect(calls.find((call) => call.startsWith('--here'))).toContain('--memory 10');
  expect(calls).toContain('layer add docker --force --no-input');
  expect(calls).toContain('network allow images.example.com --no-input');

  const plan = await vmPlanOf(provider, worktree);

  if (!plan) throw new Error('The worktree has its own VM, so its plan applies.');

  await openPorts(worktree, [3100, 4310]);
  await serveSupport(provider, worktree, plan, { auth: 4310 });

  expect((await written('log')).slice(3)).toEqual(['support 4310', 'refreshed']);
  expect(await written('calls')).toContain('ports add 3100,4310 --no-input');
});

it("a clone gets the plan's untracked files and says how far it is, then serves itself from inside", async () => {
  await inVm();
  await saveRouting(worktree, 'ticket');

  const provider = stack({ setupFiles: ['accounts.env', 'missing.env'] });
  const steps: string[] = [];

  await writeFile(join(worktree, 'accounts.env'), 'ADMIN=ada');
  await prepareVm(provider, worktree, { clone: true, onStep: (step) => steps.push(step) });

  expect(steps).toEqual(['packages', 'services', 'data']);
  expect(await written('calls')).toContain(
    '--here --no-input --network allowlist --ports none --layers docker --memory 10 --clone',
  );
  expect(await readFile(join(worktree, 'accounts.env'), 'utf8')).toBe('ADMIN=ada');

  await rm(join(worktree, '.git', 'managed-vm.json'));
  expect(await savedMode(worktree)).toBeUndefined();

  const plan = await vmPlanOf(provider, worktree);

  if (!plan) throw new Error('The visor inside the VM serves the project by its plan.');

  const before = await written('calls');

  await openPorts(worktree, [4310]);
  await serveSupport(provider, worktree, plan, { auth: 4310 });

  expect((await written('log')).slice(-2)).toEqual(['support 4310', 'refreshed']);
  expect(await written('calls')).toEqual(before);
});

it('a worktree of a project that uses Playwright can download its browsers in its own VM', async () => {
  await writeFile(join(worktree, 'package.json'), '{}');
  await writeFile(join(worktree, 'package-lock.json'), '{"packages":{"playwright-core":{}}}');
  await script('ssh', ['exit 0']);
  await prepareVm({}, worktree);

  expect((await written('calls')).find((call) => call.startsWith('network allow'))).toContain(
    'cdn.playwright.dev',
  );
});

it('a VM deleted by hand is made and set up again by the next prepare', async () => {
  await inVm();
  await prepareVm(stack(), worktree);
  await writeFile(join(root, 'vms'), '');
  await prepareVm(stack(), worktree);

  expect((await written('log')).filter((line) => line === 'set up shop')).toHaveLength(2);
});

const updating = async (...lines: string[]) => {
  const works = join(root, 'bin', 'devvm-works');

  await writeFile(works, await readFile(join(root, 'bin', 'devvm'), 'utf8'));
  await chmod(works, 0o755);
  await script('devvm', [
    `if [ "$1" = update ]; then ${lines.join('; ')}; fi`,
    'exec "$0-works" "$@"',
  ]);
};

const rebuild = (confirmed?: boolean) =>
  runVm(['rebuild', JSON.stringify({ folder: worktree, confirmed })]);

const leaveUnmarked = async () => {
  const path = join(worktree, '.git', 'managed-vm.json');
  const { marked: _marked, ...older } = JSON.parse(await readFile(path, 'utf8'));

  await writeFile(path, JSON.stringify(older));
  await rm(join(root, 'disk'), { recursive: true });
};

const timesSetUp = async () =>
  (await written('log')).filter((line) => line === 'set up shop').length;

it('a VM that devvm made again is set up again before dev servers start, once the owner has confirmed', async () => {
  await inVm();
  await prepareVm(stack(), worktree);
  await leaveUnmarked();
  await updating(`rm -rf ${singleQuote(join(root, 'disk'))}`);

  const said = spyOn(process.stdout, 'write').mockReturnValue(true);

  expect(await rebuild()).toBe(1);
  expect(String(said.mock.lastCall?.[0])).toContain('update the Visor app');
  said.mockRestore();
  expect(await vmStateOf(worktree)).toEqual({ ownVm: true, unfinished: false });

  expect(await rebuild(true)).toBe(0);
  expect(await vmStateOf(worktree)).toEqual({ ownVm: true, unfinished: true });

  await finishVm(stack(), worktree);
  expect(await timesSetUp()).toBe(2);
  await finishVm(stack(), worktree);
  await prepareVm(stack(), worktree);
  expect(await timesSetUp()).toBe(2);
});

it('data that is still in a VM after a rebuild is never set up over', async () => {
  await inVm();
  await prepareVm(stack(), worktree);

  await leaveUnmarked();

  expect(await rebuild(true)).toBe(0);
  await prepareVm(stack(), worktree);

  await updating('exit 1');
  expect(await rebuild(true)).toBe(1);
  await prepareVm(stack(), worktree);

  expect(await timesSetUp()).toBe(1);
});

it('a VM made again outside Visor is set up again too, but not when Visor can’t look', async () => {
  await inVm();
  await prepareVm(stack(), worktree);
  await rm(join(root, 'disk'), { recursive: true });
  await script('ssh', ['exit 255']);

  await expect(prepareVm(stack(), worktree)).rejects.toThrow('Run devvm in that folder to see why');
  expect(await timesSetUp()).toBe(1);

  await inVm();
  await prepareVm(stack(), worktree);
  expect(await timesSetUp()).toBe(2);
});

it('a devvm that is too old leaves what Visor knows about the VM as it was', async () => {
  await inVm();
  await prepareVm(stack(), worktree);

  const vmFile = join(worktree, '.git', 'managed-vm.json');
  const before = await readFile(vmFile, 'utf8');

  await script('devvm', ['[ "$1" = --version ] && echo 0.2.1']);
  await expect(prepareVm(stack(), worktree)).rejects.toThrow('Run devvm upgrade');

  expect(await readFile(vmFile, 'utf8')).toBe(before);
});

it('the project’s Git hooks run again in a worktree whose shared VM is deleted', async () => {
  const ran = join(root, 'ran');
  const hook = join(worktree, '.git', 'hooks', 'pre-commit');
  const git = (...args: string[]) => execa('git', args, { cwd: worktree });

  const runs = async () => {
    await rm(ran, { force: true });
    await git(
      '-c',
      'user.name=Ada',
      '-c',
      'user.email=a@b.c',
      'commit',
      '--allow-empty',
      '-qm',
      'A',
    );

    return (await Bun.file(ran).exists()) ? await readFile(ran, 'utf8') : '';
  };

  await mkdir(join(worktree, '.git', 'hooks'), { recursive: true });
  await writeFile(hook, `#!/bin/sh\necho file >> ${singleQuote(ran)}\n`);
  await chmod(hook, 0o755);
  await git('config', 'hook.lint.command', `echo named >> ${singleQuote(ran)}; true`);
  await git('config', 'hook.lint.event', 'pre-commit');

  const before = await runs();

  await prepareVm({}, worktree);
  expect(await runs()).toBe('');

  expect(await runVm(['remove', JSON.stringify({ folder: worktree })])).toBe(0);
  expect(before).toContain('file');
  expect(await runs()).toBe(before);
});

it('deletes without saving history only the VM it made for one worktree', async () => {
  const removals = async () => (await written('calls')).filter((call) => call.startsWith('rm '));
  const linked = join(root, 'linked');
  const git = (...args: string[]) => execa('git', args, { cwd: worktree });
  const remove = (folder: string) => runVm(['remove', JSON.stringify({ folder })]);

  await git('-c', 'user.name=Ada', '-c', 'user.email=a@b.c', 'commit', '--allow-empty', '-qm', 'A');
  await git('worktree', 'add', '-q', linked);

  await prepareVm({}, worktree);
  await prepareVm({}, linked);
  expect(await remove(worktree)).toBe(0);
  expect(await remove(linked)).toBe(0);

  await writeFile(join(root, 'vms'), `${linked}\n`);
  await rm(join(worktree, '.git', 'worktrees', 'linked', 'managed-vm.json'));
  await prepareVm({}, linked);
  await removeOwnVm(linked);

  expect(await removals()).toEqual([
    `rm ${worktree} --force --no-input`,
    `rm ${linked} --force --no-export --no-input`,
    `rm ${linked} --force --no-input`,
  ]);
});

it('an older worktree in a shared VM gets its own once its project has a plan', async () => {
  const shared = join(root, 'trees');

  await inVm();
  await writeFile(join(root, 'vms'), `${shared}\n`);

  await inSharedVm(shared);
  await prepareVm(stack(), worktree);
  expect(await vms()).toEqual([shared, worktree]);
});

it('data that could not be copied says why, and the next prepare copies it again', async () => {
  await inVm();

  const broken = stack({
    restore: {
      dump: ['sh', '-c', 'echo half; echo "connection refused for hunter2-secret" >&2; exit 1'],
      env: { PGPASSWORD: 'hunter2-secret' },
      load: ['cat'],
      source: 'your local database',
    },
  });

  const failure = await prepareVm(broken, worktree).then(() => '', String);

  expect(failure).toContain("Couldn't copy your local database into the VM.");
  expect(failure).toContain('connection refused');
  expect(failure).not.toContain('hunter2-secret');

  await prepareVm(stack(), worktree);

  expect(await written('log')).toEqual([
    'support unpublished',
    'support unpublished',
    'rows of ada',
    'set up shop',
  ]);
});

it("a shell opens in the worktree's folder inside its VM, with its plan's environment", async () => {
  await inVm();
  await prepareVm(stack(), worktree);
  await writeFile(
    join(root, 'login-shell'),
    `#!/bin/sh\necho "$1 $(pwd -P) $STACK" > ${singleQuote(join(root, 'opened'))}\n`,
  );
  await chmod(join(root, 'login-shell'), 0o755);

  const [command = '', ...args] = await worktreeShell(stack(), worktree);

  expect(command).toBe('ssh');
  expect(args).toContain('-t');

  const open = async () =>
    (await execa(join(root, 'bin', command), args, { env: { SHELL: join(root, 'login-shell') } }))
      .stdout;

  expect(await open()).toBe('');
  expect(await written('opened')).toEqual([`-l ${worktree} shop`]);

  await rename(join(worktree, '.git'), join(root, 'only-on-the-host'));
  expect(await open()).toBe(
    "This is the worktree's VM. Git doesn't work in here, so use it in a shell on your computer.",
  );
});

it('a worktree whose VM is gone opens no shell', async () => {
  await prepareVm({}, worktree);
  await writeFile(join(root, 'vms'), '');

  await expect(worktreeShell({}, worktree)).rejects.toThrow('No VM belongs to');
});

it('a worktree counts as unfinished until a prepare gets to its end', async () => {
  await failInstall();
  await expect(prepareVm({}, worktree)).rejects.toThrow('npm ci failed');
  expect(await vmStateOf(worktree)).toEqual({ ownVm: true, unfinished: true });

  await script('ssh', ['exit 0']);
  await prepareVm({}, worktree);
  expect(await vmStateOf(worktree)).toEqual({ ownVm: true, unfinished: false });
});

it('a worktree prepared before stays finished, even when preparing it again fails', async () => {
  await writeFile(join(root, 'vms'), `${worktree}\n`);
  await writeFile(
    join(worktree, '.git', 'managed-vm.json'),
    JSON.stringify({ folder: worktree, initialized: true }),
  );
  await failInstall();
  await script('ssh', ['case "$*" in *npm*) exit 1 ;; esac']);
  await expect(prepareVm({}, worktree)).rejects.toThrow('npm ci failed');

  expect(await vmStateOf(worktree)).toEqual({ ownVm: true, unfinished: false });
});

it('an unfinished clone is finished as a clone', async () => {
  await inVm();
  await saveRouting(worktree, 'ticket');

  const broken = stack({ initialize: ['false'] });

  await expect(prepareVm(broken, worktree, { clone: true })).rejects.toThrow('Setting up its data');
  await writeFile(join(root, 'vms'), '');
  await prepareVm(stack(), worktree);

  const made = (await written('calls')).filter((call) => call.startsWith('--here'));

  expect(made).toHaveLength(2);
  expect(made[1]).toContain('--clone');
});

it('a VM that devvm can’t read keeps what Visor knows about it, and stays', async () => {
  await inVm();
  await prepareVm(stack(), worktree);

  const vmFile = join(worktree, '.git', 'managed-vm.json');
  const before = await readFile(vmFile, 'utf8');
  const warning = `devvm: The VM state file /vms/0a1b2c3d4e5f60/vm.json can't be read.`;

  await script('devvm', [
    `echo "$*" >> ${singleQuote(join(root, 'calls'))}`,
    '[ "$1" = ls ] || exit 0',
    `echo "${warning}" >&2`,
    `echo '{"vms":[{"name":"devvm-ticket-0a1b2c3d4e5f60","folder":"","status":"Running"}]}'`,
  ]);

  await expect(prepareVm(stack(), worktree)).rejects.toThrow('0a1b2c3d4e5f60/vm.json');
  await expect(removeOwnVm(worktree)).rejects.toThrow('0a1b2c3d4e5f60/vm.json');

  expect(await readFile(vmFile, 'utf8')).toBe(before);
  expect((await written('calls')).some((call) => call.startsWith('rm'))).toBe(false);
});

it('a VM made by hand on a worktree turns its hooks off, and deleting it leaves the owner’s own choice', async () => {
  const linked = join(root, 'linked');
  const ran = join(root, 'ran');
  const git = (...args: string[]) => execa('git', args, { cwd: linked });
  const author = ['-c', 'user.name=Ada', '-c', 'user.email=a@b.c'];
  const vm = (command: string) => runVm([command, JSON.stringify({ folder: linked })]);

  const runs = async () => {
    await rm(ran, { force: true });
    await git(...author, 'commit', '--allow-empty', '-qm', 'A');

    return readFile(ran, 'utf8').catch(() => '');
  };

  await execa('git', [...author, 'commit', '--allow-empty', '-qm', 'A'], { cwd: worktree });
  await execa('git', ['worktree', 'add', '-q', linked], { cwd: worktree });
  await git('config', 'extensions.worktreeConfig', 'true');

  for (const name of ['lint', 'slow']) {
    await git('config', `hook.${name}.command`, `echo ${name} >> ${singleQuote(ran)}; true`);
    await git('config', `hook.${name}.event`, 'pre-commit');
  }

  await git('config', '--worktree', 'hook.slow.enabled', 'false');
  expect(await runs()).toBe('lint\n');

  expect(await vm('create')).toBe(0);
  expect(await runs()).toBe('');
  await git('config', '--worktree', '--add', 'hook.lint.enabled', 'false');

  await writeFile(join(root, 'vms'), `${linked}\n${root}\n`);
  expect(await vm('remove')).toBe(0);
  expect(await runs()).toBe('');

  await writeFile(join(root, 'vms'), '');
  expect(await vm('remove')).toBe(0);
  expect(await runs()).toBe('lint\n');
});

const ownCopy = async () => {
  const git = (cwd: string, ...args: string[]) =>
    execa('git', ['-c', 'user.name=Ada', '-c', 'user.email=a@b.c', ...args], { cwd });

  const commit = (cwd: string, message: string) =>
    git(cwd, 'commit', '--allow-empty', '-qm', message);

  const copy = join(root, 'copy');

  await commit(worktree, 'start');
  await git(root, 'clone', '-q', worktree, copy);
  await git(worktree, 'remote', 'add', 'devvm', `devvm-fake:${worktree}`);

  const works = join(root, 'bin', 'devvm-works');

  await writeFile(
    works,
    (await readFile(join(root, 'bin', 'devvm'), 'utf8')).replace(
      '"status":"Running"',
      '"status":"Running","git":"clone"',
    ),
  );
  await chmod(works, 0o755);

  const refs = singleQuote('+refs/heads/*:refs/remotes/devvm/*');

  await script('devvm', [
    `if [ "$1 $2" = "clone fetch" ]; then echo "$*" >> ${singleQuote(join(root, 'calls'))}; git fetch -q ${singleQuote(copy)} ${refs} && echo '{}'; exit; fi`,
    `[ "$1" = rm ] && [ -n "$(git -C ${singleQuote(copy)} status --porcelain)" ] && { echo 'devvm: this loses the uncommitted changes' >&2; exit 1; }`,
    'exec "$0-works" "$@"',
  ]);
  await writeFile(join(root, 'vms'), `${worktree}\n`);
  await writeFile(join(worktree, '.git', 'managed-vm.json'), JSON.stringify({ folder: worktree }));

  const head = async (cwd: string) => (await git(cwd, 'rev-parse', 'HEAD')).stdout;

  return { copy, commit, head };
};

it("removing a worktree's own copy moves the branch here to the VM's commits first", async () => {
  const { copy, commit, head } = await ownCopy();

  await commit(copy, 'in the VM');
  await removeOwnCopy(worktree);

  expect(await head(worktree)).toBe(await head(copy));
  expect(await vms()).toEqual([]);
});

it('a copy stays while its branch went another way here, or it holds changes not committed', async () => {
  const { copy, commit, head } = await ownCopy();

  await writeFile(join(copy, 'notes.md'), 'not committed');
  await expect(removeOwnCopy(worktree)).rejects.toThrow('loses the uncommitted changes');
  await rm(join(copy, 'notes.md'));

  await commit(copy, 'in the VM');
  await commit(worktree, 'here');

  const before = await head(worktree);

  await expect(removeOwnCopy(worktree)).rejects.toThrow('nothing was removed. They came as devvm/');
  expect(await head(worktree)).toBe(before);
  expect(await vms()).toEqual([worktree]);
});

it('a VM that shares its folder is left to the usual removal', async () => {
  await prepareVm({}, worktree);
  await removeOwnCopy(worktree);

  expect(await vms()).toEqual([worktree]);
  expect((await written('calls')).some((call) => call.startsWith('clone fetch'))).toBe(false);
});

it("a new worktree's VM works on its own copy, and still does when prepared again", async () => {
  await inVm();
  await saveRouting(worktree, 'ticket');
  await expectOwnVm(worktree);
  await prepareVm({}, worktree);

  const devvm = join(root, 'bin', 'devvm');

  await writeFile(
    devvm,
    (await readFile(devvm, 'utf8')).replace(
      '"status":"Running"',
      '"status":"Running","git":"clone"',
    ),
  );
  await prepareVm({}, worktree);

  const made = (await written('calls')).filter((call) => call.startsWith('--here'));

  expect(made).toHaveLength(2);
  expect(made.every((call) => call.endsWith('--clone'))).toBe(true);
  expect(await vmStateOf(worktree)).toEqual({ ownVm: true, unfinished: false });

  const hooks = await execa('git', ['config', 'core.hooksPath'], { cwd: worktree, reject: false });

  expect(hooks.stdout).toBe('');
});
