import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { UNREADABLE_VM } from '@visor/shared/vms/vm-protocol';
import { execa } from 'execa';

import {
  createVm,
  findVm,
  forwardPorts,
  giveVmLogins,
  listVms,
  openPortRange,
  rebuildVm,
  releasePorts,
  removeVm,
  restartVm,
  serveDesktop,
  startVm,
  stopVm,
  tellingWarnings,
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

type FakeVm = { status?: string; image?: string; git?: string; ports?: string };

const listing = ({ status = 'Running', image = 'docker+desktop', git = 'clone' }: FakeVm) =>
  JSON.stringify({
    version: 1,
    vms: [
      {
        name: 'devvm-vm-1a2b',
        folder,
        status,
        git,
        net: 'allowlist',
        image,
      },
    ],
  });

let printed = '';

const fakeVm = (vm: FakeVm = {}) =>
  mock<DevvmRun>(async (command, args, options) => {
    if (command === 'devvm') {
      const stdout =
        args[0] === 'ls'
          ? listing(vm)
          : args.join(' ').startsWith('ports --json')
            ? JSON.stringify({ version: 1, ports: vm.ports ?? 'none' })
            : '';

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

const changes = (run: ReturnType<typeof fakeVm>) =>
  run.mock.calls
    .filter(([, args]) => !['--version', 'ls'].includes(args[0] ?? '') && args[1] !== '--json')
    .map(([, args, options]) => ({ command: args.join(' '), cwd: options?.cwd }));

it('changes a VM’s ports once for all that are new or gone, and never for ones it has', async () => {
  const run = fakeVm({ ports: '3100,3200-3239' });

  await forwardPorts(folder, ['3100', '3101', '3102'], run);
  await openPortRange(folder, { min: 3200, max: 3239 }, run);
  await forwardPorts(folder, ['3200', '3239'], run);
  await releasePorts(folder, ['3100', '3101'], run);
  await forwardPorts(folder, ['3100'], fakeVm({ ports: 'all' }));

  expect(changes(run).map(({ command }) => command)).toEqual([
    'ports add 3101,3102 --no-input',
    'ports rm 3100 --no-input',
  ]);
});

it('names a VM by its folder’s path from anywhere, so one whose folder is gone can still go', async () => {
  const run = fakeVm({ git: 'on' });

  await rm(folder, { recursive: true });
  await startVm(folder, run);
  await restartVm(folder, run);
  await rebuildVm(folder, run);
  await stopVm(folder, run);

  expect(changes(run)).toEqual(
    [
      `host ${folder} --no-input`,
      `restart ${folder} --no-input`,
      `update ${folder} --force --no-export --no-input`,
      `stop ${folder} --no-input`,
    ].map((command) => ({ command, cwd: undefined })),
  );
});

it('rebuilding a VM with its own copy only moves it to newer tools', async () => {
  const run = fakeVm();

  await rebuildVm(folder, run);

  expect(changes(run)).toEqual([{ command: 'tools update --no-input', cwd: folder }]);
});

const answering =
  (answers: Record<string, string>): DevvmRun =>
  async (_, [first = '']) => {
    const stdout = answers[first] ?? '';

    return { stdout, output: stdout, exitCode: 0 };
  };

it('asks for a newer devvm when the one here is too old', async () => {
  const ls = listing({});

  await expect(listVms(answering({ '--version': '0.2.1\n', ls }))).rejects.toThrow(
    'Visor needs devvm 0.2.2 or newer, and this computer has 0.2.1. Run devvm upgrade to update it.',
  );
  expect(await listVms(answering({ '--version': '0.10.0\n', ls }))).toHaveLength(1);
});

it('leaves out a VM that devvm lists without a folder, unless every name counts', async () => {
  const { version, vms } = JSON.parse(listing({}));
  const unfinished = { name: 'devvm-half-3c4d', folder: '', status: 'Stopped' };
  const ls = JSON.stringify({ version, vms: [unfinished, ...vms] });

  expect((await listVms(answering({ ls }))).map(({ name }) => name)).toEqual(['devvm-vm-1a2b']);
  expect(await listVms(answering({ ls }), { whole: true })).toMatchObject([
    { name: 'devvm-half-3c4d', folder: '' },
    { name: 'devvm-vm-1a2b', folder },
  ]);
});

it('passes on what devvm warns about when it succeeds, without its progress or secrets', async () => {
  const told: string[] = [];

  const run = tellingWarnings(
    (warning) => told.push(warning),
    async (_, [first]) => ({
      stdout: '',
      output:
        first === 'stop'
          ? 'devvm: It failed.'
          : '==> starting\ndevvm: The disk is nearly full. token=abcdef123456\ndevvm: https://devvm.dev/docs',
      exitCode: first === 'stop' ? 1 : 0,
    }),
  );

  await run('devvm', ['host']);
  await run('devvm', ['stop']);

  expect(told).toEqual(['The disk is nearly full. token=[redacted]']);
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
  expect(run.mock.calls.find(([, args]) => args[0] === 'host')?.[1][1]).toBe(folder);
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
    'devvm clone off, devvm layer add desktop and devvm clone on',
  );
  await expect(
    serveDesktop(folder, onReady, fakeVm({ image: 'docker', git: 'on' })),
  ).rejects.toThrow(`Run devvm layer add desktop in ${folder}`);
  expect(onReady).not.toHaveBeenCalled();
});

it('finishes the copy of the repo in a VM that already exists', async () => {
  const run = fakeVm();

  await createVm({ folder, clone: true }, {}, run);

  expect(changes(run).map(({ command }) => command)).toEqual(['--here --no-input --clone']);
});

it("makes a VM once, with the project's layers beside the owner's own and their choice of agents", async () => {
  const layerFile = join(folder, 'config/devvm/layers/shop.sh');
  const layer = { name: 'shop', script: 'docker pull postgres\n' };
  const calls: string[] = [];

  await mkdir(join(folder, 'data/devvm'), { recursive: true });
  await writeFile(
    join(folder, 'data/devvm/settings.json'),
    '{"layers":["mine","docker"],"agents":["codex"]}',
  );

  const make = async () => {
    let made = false;

    const run: DevvmRun = async (_, args) => {
      const stdout = args[0] !== 'ls' ? '' : made ? listing({}) : '{"vms":[]}';

      if (args[0] === '--here') made = true;

      if (args[0] !== 'ls' && args[0] !== '--version') calls.push(args.join(' '));

      return { stdout, output: stdout, exitCode: 0 };
    };

    await createVm({ folder, clone: true }, { layers: ['docker'], layer }, run);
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

const making = (refusal: string) => {
  const said: string[] = [];
  let state: 'refused' | 'deleted' | 'made' = 'refused';

  const run: DevvmRun = async (_, args) => {
    const command = args.join(' ');

    said.push(command);

    if (args[0] === 'rm') state = 'deleted';

    if (args[0] === '--here') {
      if (state === 'refused') return { stdout: '', output: `devvm: ${refusal}`, exitCode: 1 };

      state = 'made';
    }

    const stdout = args[0] !== 'ls' ? '' : state === 'made' ? listing({}) : '{"vms":[]}';

    return { stdout, output: stdout, exitCode: 0 };
  };

  return { said, make: () => createVm({ folder, clone: true }, {}, run) };
};

it('makes a VM again when devvm says its making was cut short before it ran, and no other', async () => {
  const cutShort = making(
    "Creating devvm-vm-1a2b didn't finish, so nothing of yours is in it. Run devvm rm to delete it, then devvm to make it again.",
  );

  expect((await cutShort.make()).folder).toBe(folder);
  expect(cutShort.said).toContain('rm --here --force --no-export --no-input');

  const broken = making("devvm can't read the state of devvm-vm-1a2b.");

  await expect(broken.make()).rejects.toThrow("can't read the state");
  expect(broken.said.some((command) => command.startsWith('rm'))).toBe(false);
});

it('gives a repo the settings file its worktree setting names, and keeps one it has', async () => {
  const path = join(folder, '.git', 'config.worktree');
  const make = () => createVm({ folder, clone: true }, {}, fakeVm());

  await execa('git', ['init', '--quiet'], { cwd: folder });
  await make();

  expect(await Bun.file(path).exists()).toBe(false);

  await execa('git', ['config', 'extensions.worktreeConfig', 'yes'], { cwd: folder });
  await make();

  expect(await readFile(path, 'utf8')).toBe('');

  await writeFile(path, '[core]\n');
  await make();

  expect(await readFile(path, 'utf8')).toBe('[core]\n');
});

it('makes a VM of a folder that is no repository, whatever the owner’s own Git config says', async () => {
  const before = process.env.GIT_CONFIG_GLOBAL;
  const config = join(folder, 'gitconfig');

  await writeFile(config, '[extensions]\n\tworktreeConfig = true\n');
  process.env.GIT_CONFIG_GLOBAL = config;

  try {
    expect((await createVm({ folder, clone: true }, {}, fakeVm())).folder).toBe(folder);
  } finally {
    if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = before;
  }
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

  await giveVmLogins(folder, [login], {}, run);
  expect(secrets.size).toBe(3);

  for (const name of secrets.keys()) expect(name.length).toBeLessThanOrEqual(40);

  await removeVm(folder, {}, run);

  expect([...secrets.keys()]).toEqual(Object.keys(OWNERS));
  expect(said).toContain(`rm ${folder} --force --no-input`);
});

it('counts a VM as deleted even when its logins can’t be cleaned up', async () => {
  const { run } = deleting();

  const broken: DevvmRun = async (command, args) =>
    args[0] === 'secret'
      ? { stdout: '', output: 'devvm: The Keychain is locked.', exitCode: 1 }
      : run(command, args);

  expect(await removeVm(folder, {}, broken)).toEqual({ removed: true });
});

it('never deletes the only copy of a VM’s work when its folder is gone, and says how to', async () => {
  const { run: there, said } = deleting();

  const run: DevvmRun = async (...asked) => {
    const ran = await there(...asked);

    return { ...ran, stdout: ran.stdout.replace('"status"', '"folder_state":"gone","status"') };
  };

  await expect(removeVm(folder, {}, run)).rejects.toThrow(
    'run devvm rm --no-clone-check devvm-vm-1a2b in a terminal',
  );
  expect(said.some((command) => command.startsWith('rm'))).toBe(false);
});

it('says in Visor’s words that a VM still has commits to bring back', async () => {
  const { run } = deleting(
    "==> There's no way to ask here whether to fetch the clone's work, so devvm kept the VM as it is. Run devvm clone fetch first, or devvm rm in a terminal.",
  );

  await expect(removeVm(folder, {}, run)).rejects.toThrow('Bring them back first');
});

it('says in Visor’s words that a VM has changes nobody committed', async () => {
  const { run } = deleting(
    "devvm: Going ahead loses the uncommitted changes in the VM's clone, which can't be confirmed here. Run devvm rm in a terminal without --no-input to confirm.",
  );

  await expect(removeVm(folder, {}, run)).rejects.toThrow('Commit or discard them first');
});

const damaged = (name: string, warned = true): DevvmRun => {
  const hash = name.slice(name.lastIndexOf('-') + 1);

  return async (_, [first]) => {
    const stdout =
      first === 'ls' ? JSON.stringify({ vms: [{ name, folder: '', status: 'Stopped' }] }) : '';

    const warning = warned
      ? `devvm: The VM state file /data/vms/${hash}/vm.json can't be read. Fix the file to use the VM again.\n`
      : '';

    return { stdout, output: `${warning}${stdout}`, exitCode: 0 };
  };
};

const hashOf = (path: string) => createHash('sha1').update(path).digest('hex').slice(0, 14);

it('says which file is damaged when devvm can’t read a folder’s VM, however the VM got its name', async () => {
  const shop = join(folder, 'My shop (copy)');
  const long = join(folder, 'a-very-long-name-for-a-folder');

  await mkdir(shop);

  for (const [name, path] of [
    ['devvm-my-shop-copy-00000000000000', shop],
    ['devvm-a-very-long-name-for-00000000000000', long],
    [`devvm-a-ver-${hashOf(long)}`, long],
  ] as const) {
    const run = damaged(name);
    const why = `${UNREADABLE_VM} ${name}, which looks like the VM of ${path}`;

    await expect(findVm(path, run)).rejects.toThrow(why);
    await expect(findVm(path, run)).rejects.toThrow('/vm.json can');
    await expect(removeVm(path, {}, run)).rejects.toThrow(why);
    await expect(createVm({ folder: path, clone: false }, {}, run)).rejects.toThrow(why);
  }
});

it('a VM of another folder that devvm can’t read, or one it didn’t finish making, blocks nothing', async () => {
  const own = `devvm-${basename(folder).toLowerCase()}-${hashOf(folder)}`;

  expect(await findVm(folder, damaged('devvm-elsewhere-00000000000000'))).toBeUndefined();
  expect(await findVm(folder, damaged(own, false))).toBeUndefined();
  await expect(findVm(folder, damaged(own))).rejects.toThrow(UNREADABLE_VM);
});

it('leaves out a login that devvm won’t let the VM use, and gives the others', async () => {
  const { run: there, secrets } = deleting();
  let refusals = 0;

  const run: DevvmRun = async (command, args, options) =>
    args[1] === 'use' && !refusals++
      ? { stdout: '', output: 'devvm: Another secret fills it.', exitCode: 1 }
      : there(command, args, options);

  const loginFor = (variable: string) => ({ host: 'npm.example.com', variable, value: variable });
  const { refused } = await giveVmLogins(folder, ['ONE', 'TWO'].map(loginFor), {}, run);

  expect([...refused]).toEqual([['ONE', 'devvm failed: Another secret fills it.']]);
  expect([...secrets.values()]).toContainEqual(['devvm-site']);
});
