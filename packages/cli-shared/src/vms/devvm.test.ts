import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { execa } from 'execa';

import {
  createVm,
  giveVmLogins,
  listVms,
  openPortRange,
  removeVm,
  serveDesktop,
  vmExec,
} from './devvm';
import type { DevvmRun } from './devvm';
import { runInShell } from './vm-shell.fixture';

const { XDG_CONFIG_HOME, XDG_DATA_HOME } = process.env;

let folder = '';

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'vm-')));
  Object.assign(process.env, {
    XDG_CONFIG_HOME: join(folder, 'config'),
    XDG_DATA_HOME: join(folder, 'data'),
  });
});

afterEach(async () => {
  for (const [name, value] of Object.entries({ XDG_CONFIG_HOME, XDG_DATA_HOME })) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

  await rm(folder, { recursive: true, force: true });
});

type FakeVm = { status?: string; image?: string };

const listing = ({ status = 'Running', image = 'docker+desktop' }: FakeVm) =>
  JSON.stringify({
    version: 1,
    vms: [
      {
        name: 'devvm-vm-1a2b',
        folder,
        status,
        git: 'clone',
        net: 'allowlist',
        image,
      },
    ],
  });

let printed = '';

const fakeVm = (vm: FakeVm = {}) =>
  mock<DevvmRun>(async (command, args, options) => {
    if (command === 'devvm') {
      const stdout = args[0] === 'ls' ? listing(vm) : '';

      return { stdout, output: stdout, exitCode: 0 };
    }

    const remote = args.at(-1) ?? '';

    const { stdout, exitCode } = await runInShell(remote, options?.input);

    printed = stdout;

    return { stdout: '', output: '', exitCode };
  });

it('lists VMs by the folder each mounts, with a desktop when their image has its layer', async () => {
  const run = fakeVm({ status: 'Stopped' });

  expect(await listVms(run)).toEqual([
    {
      name: 'devvm-vm-1a2b',
      folder,
      running: false,
      clone: true,
      network: 'allowlist',
      image: 'docker+desktop',
      desktop: true,
    },
  ]);
});

it('opens a range of the VM’s ports here', async () => {
  const run = fakeVm();

  await openPortRange(folder, { min: 3960, max: 3999 }, run);

  expect(run.mock.lastCall?.[1]).toEqual(['ports', 'add', '3960-3999', '--no-input']);
});

it('runs argv literally in the folder over ssh and keeps its exit status', async () => {
  const run = fakeVm();

  const argv = [
    'sh',
    '-c',
    'pwd; printf "%s\n" "$1"; exit 7',
    'command',
    "two words; $(false) 'quoted'",
  ];

  expect((await vmExec(folder, folder, argv, {}, run)).exitCode).toBe(7);
  expect(printed).toBe(`${folder}\ntwo words; $(false) 'quoted'`);

  const ssh = run.mock.calls.find(([command]) => command === 'ssh');

  expect(ssh?.[1].slice(-3, -1)).toEqual(['devvm-vm-1a2b', '--']);
  expect(ssh?.[2]).toEqual({ stream: true, heartbeat: true, detached: false });
  expect(run.mock.calls.find(([, args]) => args[0] === 'host')?.[2]).toEqual({ cwd: folder });
});

it('refuses a folder without a VM and a cwd the VM cannot see', async () => {
  const run = fakeVm();

  await expect(vmExec(join(folder, 'other'), folder, ['true'], {}, run)).rejects.toThrow(
    'No VM belongs',
  );
  await expect(vmExec(folder, tmpdir(), ['true'], {}, run)).rejects.toThrow("isn't inside");
  await expect(vmExec(folder, folder, ['true'], { shared: true }, run)).rejects.toThrow(
    "can't work on the files here",
  );
  expect(run.mock.calls.some(([command]) => command === 'ssh')).toBe(false);
});

it('says how to give a VM a desktop when its image has none', async () => {
  const onReady = mock();

  await expect(serveDesktop(folder, onReady, fakeVm({ image: 'docker' }))).rejects.toThrow(
    `Run devvm layer add desktop in ${folder}`,
  );
  expect(onReady).not.toHaveBeenCalled();
});

it('finishes the copy of the repo in a VM that already exists', async () => {
  const run = fakeVm();

  await createVm({ folder, network: 'allowlist', clone: true }, {}, run);

  expect(run.mock.calls.map(([, args]) => args)).toContainEqual([
    '--here',
    '--no-input',
    '--clone',
  ]);
});

it("makes a VM once, with the project's layers on the owner's own", async () => {
  const layerFile = join(folder, 'config/devvm/layers/shop.sh');
  const layer = { name: 'shop', script: 'docker pull postgres\n' };
  const calls: string[] = [];

  await mkdir(join(folder, 'data/devvm'), { recursive: true });
  await writeFile(join(folder, 'data/devvm/settings.json'), '{"layers":["mine","docker"]}');

  const make = async () => {
    let made = false;

    const run: DevvmRun = async (_, args) => {
      const stdout = args[0] !== 'ls' ? '' : made ? listing({}) : '{"vms":[]}';

      if (args[0] !== 'ls') calls.push(args.join(' '));

      made = true;

      return { stdout, output: stdout, exitCode: 0 };
    };

    await createVm(
      { folder, network: 'allowlist', clone: true },
      { layers: ['docker'], layer },
      run,
    );
  };

  await make();

  expect(await readFile(layerFile, 'utf8')).toBe(layer.script);

  await writeFile(join(folder, 'config/devvm/config.toml'), 'layers = ["dotfiles"]\n');
  await make();

  expect(calls).toEqual([
    '--here --no-input --network allowlist --ports none --layers mine,docker,shop --clone',
    '--here --no-input --network allowlist --ports none --layers dotfiles,docker,shop --clone',
  ]);
});

it('gives a repo the settings file its worktree setting names, and keeps one it has', async () => {
  const path = join(folder, '.git', 'config.worktree');
  const make = () => createVm({ folder, network: 'allowlist', clone: true }, {}, fakeVm());

  await execa('git', ['init', '--quiet'], { cwd: folder });
  await make();

  expect(await Bun.file(path).exists()).toBe(false);

  await execa('git', ['config', 'extensions.worktreeConfig', 'true'], { cwd: folder });
  await make();

  expect(await readFile(path, 'utf8')).toBe('');

  await writeFile(path, '[core]\n');
  await make();

  expect(await readFile(path, 'utf8')).toBe('[core]\n');
});

it('gives the reason devvm failed without its progress', async () => {
  const run = mock<DevvmRun>(async () => ({
    stdout: '',
    output: '==> copying\ndevvm: The copy failed. Run devvm again.\ndevvm: https://devvm.dev/docs',
    exitCode: 1,
  }));

  await expect(listVms(run)).rejects.toThrow(/^devvm failed: The copy failed\. Run devvm again\.$/);
});

it('keeps a token devvm printed out of the reason it failed', async () => {
  const run = mock<DevvmRun>(async () => ({
    stdout: '',
    output: 'npm error 401 for _authToken=abcdef123456',
    exitCode: 1,
  }));

  await expect(listVms(run)).rejects.toThrow(/401 for _authToken=\[redacted\]$/);
});

const OWNERS = { stripe: [], 'visor-login-elsewhere': ['devvm-other'] };

const deleting = (refusal?: string) => {
  const secrets = new Map<string, string[]>(Object.entries(OWNERS));
  const said: string[] = [];

  const run: DevvmRun = async (_command, args) => {
    const [group, action, name = ''] = args;

    said.push(args.join(' '));

    if (group === 'rm' && refusal) return { stdout: '', output: refusal, exitCode: 1 };

    if (group === 'rm') for (const [id] of secrets) if (!(id in OWNERS)) secrets.set(id, []);

    if (action === 'set') secrets.set(name, []);

    if (action === 'use') secrets.set(name, ['devvm-site']);

    if (group === 'secret' && action === 'rm') secrets.delete(name);

    const listed = [...secrets].map(([id, used_by]) => ({ name: id, used_by }));

    const stdout =
      group === 'ls' ? listing({}) : action === '--json' ? JSON.stringify({ secrets: listed }) : '';

    return { stdout, output: stdout, exitCode: 0 };
  };

  return { run, said, secrets };
};

it('deletes a VM, then the logins that no other VM uses', async () => {
  const { run, said, secrets } = deleting();
  const login = { host: 'npm.example.com', variable: 'NODE_AUTH_TOKEN', value: 'npm_one' };

  await giveVmLogins(folder, [login], run);
  expect(secrets.size).toBe(3);

  for (const name of secrets.keys()) expect(name.length).toBeLessThanOrEqual(40);

  await removeVm(folder, run);

  expect([...secrets.keys()]).toEqual(Object.keys(OWNERS));
  expect(said.some((command) => command.startsWith('rm --force --no-export'))).toBe(true);
});

it('says in Visor’s words that a VM still has commits to bring back', async () => {
  const { run } = deleting(
    "==> There's no way to ask here whether to fetch the clone's work, so devvm kept the VM as it is. Run devvm clone fetch first, or devvm rm in a terminal.",
  );

  await expect(removeVm(folder, run)).rejects.toThrow('Bring them back first');
});
