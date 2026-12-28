import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parse } from 'plist';

import { createLoginAgent, daemonLaunch } from './login-agent';

const homes: string[] = [];

afterEach(async () => {
  delete process.env.EXPORTED_SECRET;

  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true });
});

// oxlint-disable-next-line visor/comments -- macOS has no systemd
// A Mac's login agent never asks systemd.
const noSystemd = async () => {
  throw new Error('A Mac has no systemd.');
};

const launch = {
  executable: '/Applications/Visor.app/Contents/MacOS/bun',
  daemon: '/Applications/Visor.app/Contents/Resources/app/server/shared-backend.js',
  root: '/Users/owner/.config/visor',
  resources: '/Applications/Visor.app/Contents/Resources/app',
};

test('a checkout, a dev server and a one-off port never start at login', () => {
  const argv = ['bun', launch.daemon, '--root', launch.root, '--resources', launch.resources];

  expect(daemonLaunch(argv, launch.executable, 'darwin')).toEqual(launch);
  expect(daemonLaunch(argv, launch.executable, 'linux')).toEqual(launch);
  expect(daemonLaunch(argv, launch.executable, 'win32')).toBeUndefined();
  expect(
    daemonLaunch(
      ['bun', '/repo/src/server/local-backend/cli.ts', 'start'],
      launch.executable,
      'linux',
    ),
  ).toBeUndefined();
  expect(daemonLaunch(['bun', '/repo/serve.ts'], launch.executable, 'darwin')).toBeUndefined();
  expect(
    daemonLaunch(['bun', '/repo/src/server/local-backend/daemon.ts'], launch.executable, 'darwin'),
  ).toBeUndefined();
  expect(daemonLaunch([...argv, '--port', '4100'], launch.executable, 'darwin')).toBeUndefined();
});

test('the terminal download’s backend starts at login too', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-login-download-'));
  const daemon = join(root, 'apps/app/src/server/local-backend/daemon.ts');
  const argv = ['bun', daemon, '--root', launch.root, '--resources', launch.resources];

  homes.push(root);
  await Bun.write(daemon, '');
  expect(daemonLaunch(argv, join(root, 'bun'), 'linux')).toBeUndefined();

  await Bun.write(join(root, 'apps/app/build.json'), '{}');
  expect(daemonLaunch(argv, join(root, 'bun'), 'linux')).toEqual({
    ...launch,
    daemon,
    executable: join(root, 'bun'),
  });
  expect(daemonLaunch(argv, join(root, 'bin/Visor'), 'darwin')).toHaveProperty(
    'executable',
    join(root, 'bun'),
  );
});

test("the app's compiled backend starts at login as the program its Bun runs", async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));

  homes.push(home);

  const macBun = join(home, 'Visor.app/Contents/MacOS/bun');
  const macProgram = join(home, 'Visor.app/Contents/Resources/app/server/visor-backend.aot');
  const linuxProgram = '/opt/visor-desktop/Resources/app/server/visor-backend.aot';

  const compiledMac = daemonLaunch(
    [
      'bun',
      '/$bunfs/root/backend-aot-entry.ts',
      '--root',
      launch.root,
      '--resources',
      launch.resources,
    ],
    macBun,
    'darwin',
  );

  expect(compiledMac).toEqual({
    executable: macBun,
    daemon: macProgram,
    root: launch.root,
    resources: launch.resources,
  });

  const compiledLinux = daemonLaunch(
    [
      'bun',
      '/$bunfs/root/backend-aot-entry.ts',
      '--root',
      linuxLaunch.root,
      '--resources',
      linuxLaunch.resources,
    ],
    linuxLaunch.executable,
    'linux',
  );

  expect(compiledLinux).toEqual({
    executable: linuxLaunch.executable,
    daemon: linuxProgram,
    root: linuxLaunch.root,
    resources: linuxLaunch.resources,
  });

  expect(
    daemonLaunch(
      [
        'bun',
        '/$bunfs/root/backend-aot-entry.ts',
        '--root',
        launch.root,
        '--resources',
        launch.resources,
      ],
      '/repo/apps/app/dist/server/visor-backend',
      'darwin',
    ),
  ).toBeUndefined();

  const agent = createLoginAgent({
    launch: compiledMac,
    account: async () => ({ username: 'owner', home }),
    platform: 'darwin',
    systemctl: noSystemd,
  });

  await agent.setEnabled(true);

  const plist = await readFile(
    join(home, 'Library/LaunchAgents/dev.visor.desktop.backend.plist'),
    'utf8',
  );

  expect(parse(plist)).toMatchObject({
    ProgramArguments: [
      macBun,
      '--aot-program-file',
      macProgram,
      '--root',
      launch.root,
      '--resources',
      launch.resources,
    ],
  });

  const linuxAgent = createLoginAgent({
    launch: compiledLinux,
    account: async () => ({ username: 'owner', home }),
    platform: 'linux',
    systemctl: async () => {},
  });

  await linuxAgent.setEnabled(true);

  const unit = await readFile(
    join(home, '.config/systemd/user/dev.visor.desktop.backend.service'),
    'utf8',
  );

  expect(unit).toContain(
    `ExecStart="${linuxLaunch.executable}" "--aot-program-file" "${linuxProgram}" "--root" "${linuxLaunch.root}" "--resources" "${linuxLaunch.resources}"`,
  );
});

const macAgent = async (root = launch.root) => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));

  homes.push(home);

  // oxlint-disable-next-line visor/comments -- avoid running an installed Visor.app
  // An executable of its own, so an installed Visor.app's Visor program isn't the one it runs.
  const executable = join(home, 'bin/bun');

  const agent = createLoginAgent({
    launch: { ...launch, executable, root },
    account: async () => ({ username: 'owner', home }),
    platform: 'darwin',
    systemctl: noSystemd,
  });

  await agent.setEnabled(true);

  return { executable, path: join(home, 'Library/LaunchAgents/dev.visor.desktop.backend.plist') };
};

test('the agent starts the backend as the app does, and only a crash brings it back', async () => {
  const { executable, path } = await macAgent('/Users/owner/Visor & <co>');
  const plist = await readFile(path, 'utf8');

  expect(parse(plist)).toMatchObject({
    ProgramArguments: [
      executable,
      '--no-env-file',
      launch.daemon,
      '--root',
      '/Users/owner/Visor & <co>',
      '--resources',
      launch.resources,
    ],
    StandardOutPath: '/Users/owner/Visor & <co>/backend.log',
    KeepAlive: { Crashed: true },
    Umask: 0o077,
  });
  expect(plist).not.toContain('SuccessfulExit');

  if (existsSync('/usr/bin/plutil')) {
    const lint = Bun.spawnSync(['/usr/bin/plutil', '-lint', path]);

    expect(lint.exitCode).toBe(0);
  }
});

test.skipIf(process.platform !== 'darwin')(
  'the agent runs its backend with no more limits than the app gives one',
  async () => {
    const { path } = await macAgent();
    const json = Bun.spawnSync(['/usr/bin/plutil', '-convert', 'json', '-o', '-', path]);
    const agent = JSON.parse(json.stdout.toString());

    expect(agent.ProcessType).toBe('Interactive');
    expect(agent.KeepAlive).toEqual({ Crashed: true });
    expect(agent.Label).toBe('dev.visor.desktop.backend');
  },
);

test('turning it on writes the agent, off removes it, and a refresh only keeps one already on', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));

  homes.push(home);

  const agent = createLoginAgent({
    launch,
    account: async () => ({ username: 'owner', home }),
    platform: 'darwin',
    systemctl: noSystemd,
  });

  const path = join(home, 'Library/LaunchAgents/dev.visor.desktop.backend.plist');

  process.env.EXPORTED_SECRET = 'private-secret';
  await agent.refresh();
  expect(existsSync(path)).toBe(false);

  expect(await agent.setEnabled(true)).toEqual({ available: true, enabled: true });

  const written = await readFile(path, 'utf8');

  expect(parse(written)).toMatchObject({ EnvironmentVariables: { HOME: home } });
  expect(written).not.toContain('private-secret');

  await writeFile(path, 'stale');
  await agent.refresh();
  expect(await readFile(path, 'utf8')).toBe(written);

  expect(await agent.setEnabled(false)).toEqual({ available: true, enabled: false });
  expect(existsSync(path)).toBe(false);
});

test.each([
  ['darwin', 'Library/LaunchAgents/dev.visor.desktop.backend.plist'],
  ['linux', '.config/systemd/user/dev.visor.desktop.backend.service'],
])('on %s another profile’s agent reads as off and is left alone', async (platform, file) => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));
  const path = join(home, file);
  const profile = join(home, String.raw`50% "Visor" $HOME & \ <co>`);
  const linked = join(home, 'linked');

  homes.push(home);
  await mkdir(profile);
  await symlink(profile, linked);

  const agentFor = (changes: Partial<typeof launch>) =>
    createLoginAgent({
      launch: { ...launch, root: linked, ...changes },
      account: async () => ({ username: 'owner', home }),
      platform,
      systemctl: async () => {},
    });

  await agentFor({}).setEnabled(true);

  const written = await readFile(path, 'utf8');

  const other = agentFor({ root: '/Users/owner/visor-test' });

  await other.refresh();
  expect(await other.status()).toEqual({ available: true, enabled: false });
  expect(await other.setEnabled(false)).toEqual({ available: true, enabled: false });
  expect(await readFile(path, 'utf8')).toBe(written);
  expect(await agentFor({ root: profile }).status()).toEqual({ available: true, enabled: true });

  await agentFor({ root: profile, resources: '/opt/updated' }).refresh();
  expect(await readFile(path, 'utf8')).toContain('/opt/updated');

  await agentFor({ resources: '/opt/again' }).refresh();
  expect(await readFile(path, 'utf8')).toContain('/opt/again');

  await agentFor({ root: profile }).setEnabled(false);
  expect(existsSync(path)).toBe(false);
});

test('the terminal download’s agent runs its Bun as Visor, never the visor command beside it', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));

  homes.push(home);

  const executable = join(home, 'visor/bun');
  const path = join(home, 'Library/LaunchAgents/dev.visor.desktop.backend.plist');

  await Bun.write(join(home, 'visor/visor'), '');

  const agent = createLoginAgent({
    launch: { ...launch, executable },
    account: async () => ({ username: 'owner', home }),
    platform: 'darwin',
    systemctl: noSystemd,
  });

  await agent.setEnabled(true);
  expect(parse(await readFile(path, 'utf8'))).toHaveProperty(['ProgramArguments', 0], executable);

  await Bun.write(join(home, 'visor/bin/Visor'), '');
  await agent.setEnabled(true);

  const plist = await readFile(path, 'utf8');

  expect(parse(plist)).toHaveProperty(['ProgramArguments', 0], join(home, 'visor/bin/Visor'));
  expect(parse(plist)).toHaveProperty(
    ['EnvironmentVariables', 'PATH'],
    expect.stringMatching(new RegExp(`^${join(home, 'visor')}:`)),
  );
});

test('the agent runs the app’s Visor program when it has one, so macOS names the item Visor', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));

  homes.push(home);

  const macos = join(home, 'Visor.app/Contents/MacOS');
  const bundled = { ...launch, executable: join(macos, 'bun') };
  const path = join(home, 'Library/LaunchAgents/dev.visor.desktop.backend.plist');

  const agent = createLoginAgent({
    launch: bundled,
    account: async () => ({ username: 'owner', home }),
    platform: 'darwin',
    systemctl: noSystemd,
  });

  await agent.setEnabled(true);
  expect(parse(await readFile(path, 'utf8'))).toHaveProperty(
    ['ProgramArguments', 0],
    bundled.executable,
  );

  await mkdir(macos, { recursive: true });
  await writeFile(join(macos, 'Visor'), '');
  await agent.setEnabled(true);
  expect(parse(await readFile(path, 'utf8'))).toHaveProperty(
    ['ProgramArguments', 0],
    join(macos, 'Visor'),
  );
});

const linuxLaunch = {
  executable: '/opt/visor-desktop/bin/bun',
  daemon: '/opt/visor-desktop/Resources/app/server/shared-backend.js',
  root: '/home/owner/.config/visor',
  resources: '/opt/visor-desktop/Resources/app',
};

const linuxUnit = async (root: string) => {
  const parent = await mkdtemp(join(tmpdir(), 'pi-login-home-'));
  // oxlint-disable-next-line visor/comments -- systemd Environment lines keep $ and quotes
  // A home with $ and " in it, which an Environment line keeps as written.
  const home = join(parent, 'a$b "c"');

  homes.push(parent);
  await mkdir(home);

  const agent = createLoginAgent({
    launch: { ...linuxLaunch, root },
    account: async () => ({ username: 'owner', home }),
    platform: 'linux',
    systemctl: async () => {},
  });

  await agent.setEnabled(true);

  const unit = await readFile(
    join(home, '.config/systemd/user/dev.visor.desktop.backend.service'),
    'utf8',
  );

  return { parent, unit };
};

test('on Linux a systemd user service starts the backend as the app does, back after a crash only', async () => {
  const { parent, unit } = await linuxUnit('/home/owner/50% "Visor" $HOME');

  expect(unit).toContain(
    String.raw`ExecStart="/opt/visor-desktop/bin/bun" "--no-env-file" "/opt/visor-desktop/Resources/app/server/shared-backend.js" "--root" "/home/owner/50%% \"Visor\" $$HOME"`,
  );
  // systemd takes a working directory as written, quotes and all, and $ only means a variable on the command line.
  expect(unit).toContain('WorkingDirectory=/opt/visor-desktop/Resources/app\n');
  expect(unit).toContain(String.raw`Environment="HOME=${parent}/a$b \"c\""`);
  expect(unit).toContain('StandardOutput=append:/home/owner/50%% "Visor" $HOME/backend.log');
  expect(unit).toContain('UMask=0077');
  expect(unit).toContain('Restart=on-abnormal');
  expect(unit).toContain('WantedBy=default.target');
  await expect(linuxUnit('/home/owner/two\nlines')).rejects.toThrow('one line');
});

test('on Linux turning it on writes and enables the service, and off disables and removes it', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));
  const calls: string[][] = [];

  homes.push(home);

  const agent = createLoginAgent({
    launch: linuxLaunch,
    account: async () => ({ username: 'owner', home }),
    platform: 'linux',
    systemctl: async (args) => {
      calls.push(args);
    },
  });

  const path = join(home, '.config/systemd/user/dev.visor.desktop.backend.service');

  expect(await agent.setEnabled(true)).toEqual({ available: true, enabled: true });
  expect(await readFile(path, 'utf8')).toContain(`Environment="HOME=${home}"`);
  await agent.refresh();
  expect(await agent.setEnabled(false)).toEqual({ available: true, enabled: false });
  expect(existsSync(path)).toBe(false);
  expect(calls).toEqual([
    ['daemon-reload'],
    ['enable', 'dev.visor.desktop.backend.service'],
    ['daemon-reload'],
    ['disable', 'dev.visor.desktop.backend.service'],
  ]);
});

test('a backend started at login gets the app’s manifest, CLIs and skills, as the app gives it', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));
  const resources = join(home, 'opt/visor-desktop/Resources/app');

  homes.push(home);
  await mkdir(join(resources, 'bin'), { recursive: true });
  await mkdir(join(resources, 'skills'));
  await writeFile(join(resources, 'app.json'), '{}');

  const agent = createLoginAgent({
    launch: { ...linuxLaunch, resources },
    account: async () => ({ username: 'owner', home }),
    platform: 'linux',
    systemctl: async () => {},
  });

  await agent.setEnabled(true);

  const unit = await readFile(
    join(home, '.config/systemd/user/dev.visor.desktop.backend.service'),
    'utf8',
  );

  expect(unit).toContain(`Environment="VISOR_APP_MANIFEST=${join(resources, 'app.json')}"`);
  expect(unit).toContain(`Environment="VISOR_BUNDLED_TOOLS=${join(resources, 'bin')}"`);
  expect(unit).toContain(`Environment="VISOR_BUNDLED_SKILLS=${join(resources, 'skills')}"`);
  expect(unit).toMatch(new RegExp(`Environment="PATH=[^"]*:${join(resources, 'bin')}"`));
});

test('a service systemd won’t enable is removed again, so it never reads as on', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));

  homes.push(home);

  const agent = createLoginAgent({
    launch: linuxLaunch,
    account: async () => ({ username: 'owner', home }),
    platform: 'linux',
    systemctl: async () => {
      throw new Error('Failed to connect to bus');
    },
  });

  await expect(agent.setEnabled(true)).rejects.toThrow('bus');
  expect(await agent.status()).toEqual({ available: true, enabled: false });
});

test('a backend that isn’t the desktop app’s says so', async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-login-home-'));

  homes.push(home);

  const agent = createLoginAgent({
    launch: undefined,
    account: async () => ({ username: 'owner', home }),
    platform: 'darwin',
    systemctl: noSystemd,
  });

  expect(await agent.status()).toEqual({ available: false, enabled: false });
  await expect(agent.setEnabled(true)).rejects.toThrow('desktop app');
});
