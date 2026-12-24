import { afterAll, beforeAll, expect, test } from 'bun:test';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { eventually } from '@visor/testing/eventually.fixture';

import { compileLauncher } from './compile-launcher';
import { writeInfoPlist } from './info-plist';
import { temporaryDirectories } from './temporary.fixture';

const mac = process.platform === 'darwin';

// oxlint-disable-next-line visor/comments -- clang's compile time
// clang takes a second or more, longer while the rest of the suite runs, so the launcher compiles
// once for every test here instead of once each.
let launcherDirectory: string | undefined;
let launcher = '';
let background = '';

beforeAll(async () => {
  launcherDirectory = await mkdtemp(join(tmpdir(), 'visor-native-launcher-'));
  launcher = join(launcherDirectory, 'launcher');
  background = join(launcherDirectory, 'Visor');
  await Promise.all([
    compileLauncher(join(import.meta.dir, 'launcher.c'), launcher),
    mac ? compileLauncher(join(import.meta.dir, 'background.c'), background) : undefined,
  ]);

  if (!mac) {
    const source = join(launcherDirectory, 'preload.c');

    await writeFile(source, 'int fixture_preload(void) { return 0; }');

    const compiler = Bun.spawn(
      ['/usr/bin/cc', '-shared', '-fPIC', source, '-o', join(launcherDirectory, 'preload.so')],
      { stdout: 'ignore', stderr: 'pipe' },
    );

    expect(await compiler.exited).toBe(0);
  }
});

afterAll(async () => {
  if (launcherDirectory) await rm(launcherDirectory, { recursive: true, force: true });
});

const temporary = temporaryDirectories('visor-native-test-');

const nativeFixture = async (main = 'launcher') => {
  const root = await temporary();
  const bin = join(root, 'Contents/MacOS');
  const executable = join(bin, main);
  const resources = join(root, 'Contents/Resources');

  await Promise.all([mkdir(bin, { recursive: true }), mkdir(resources, { recursive: true })]);
  await copyFile(launcher, executable);
  await writeInfoPlist(join(root, 'Contents/Info.plist'), { CFBundleExecutable: main });

  if (!mac) {
    for (const library of ['libcef.so', 'libvk_swiftshader.so']) {
      await copyFile(join(launcherDirectory!, 'preload.so'), join(bin, library));
    }
  }

  return { root: await realpath(root), bin: await realpath(bin), resources };
};

const environmentProbe = `const launcher = Number(process.env.ELECTROBUN_LAUNCHER_PID);
    process.kill(launcher, 0);
    console.log(JSON.stringify({cwd:process.cwd(),args:process.execArgv,
      dotenv:process.env.DURABLE_FIXTURE_DOTENV ?? null,
      inherited:process.env.DURABLE_FIXTURE_PARENT ?? null,
      options:process.env.BUN_OPTIONS ?? null, nodeOptions:process.env.NODE_OPTIONS ?? null,
      path:process.env.PATH,bunPath:Bun.which("bun"),parent:process.ppid,launcher,
      identity:process.env.__CFBundleIdentifier ?? null,service:process.env.XPC_SERVICE_NAME ?? null,
      preload:process.env.LD_PRELOAD ?? null,
      launchedAt:Number(process.env.VISOR_LAUNCHED_AT_MS),
      home:process.env.HOME,tmp:process.env.TMPDIR,lang:process.env.LANG}));`;

const launchEnvironmentProbe = (root: string, bin: string) =>
  Bun.spawn([join(bin, 'launcher')], {
    cwd: '/',
    env: {
      HOME: root,
      DURABLE_FIXTURE_PARENT: 'fixture',
      BUN_OPTIONS: '--visor-fixture-invalid-option',
      NODE_OPTIONS: '--visor-fixture-invalid-option',
      ELECTROBUN_LAUNCHER_PID: '1',
      __CFBundleIdentifier: 'untrusted.fixture',
      XPC_SERVICE_NAME: 'application.dev.visor.desktop.fixture',
      TMPDIR: root,
      LANG: 'untrusted',
      PATH: '/untrusted/fixture',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

test('native Bun launcher preserves a live application parent and suppresses dotenv and inherited options', async () => {
  const { root, bin, resources } = await nativeFixture();

  await symlink(process.execPath, join(bin, 'bun'));
  await writeFile(join(bin, '.env'), 'DURABLE_FIXTURE_DOTENV=loaded');
  await writeFile(join(resources, 'main.js'), environmentProbe);

  const before = Date.now();
  const child = launchEnvironmentProbe(root, bin);
  const stdout = await new Response(child.stdout).text();

  expect(await child.exited).toBe(0);

  const result = JSON.parse(stdout);

  expect(result.launchedAt).toBeGreaterThanOrEqual(before);
  expect(result.launchedAt).toBeLessThanOrEqual(Date.now());

  expect(result.dotenv).toBeNull();
  expect(result.inherited).toBeNull();
  expect(result.options).toBeNull();
  expect(result.nodeOptions).toBeNull();
  expect(result.args).toEqual(['--no-env-file']);
  expect(result.parent).toBe(child.pid);
  expect(result.launcher).toBe(child.pid);
  expect(result.identity).toBe(mac ? 'dev.visor.desktop' : null);
  expect(result.service).toBe(mac ? 'application.dev.visor.desktop.fixture' : null);
  expect(result.preload).toBe(mac ? null : `${bin}/libcef.so:${bin}/libvk_swiftshader.so`);
  expect(result.home).toBe(root);
  expect(result.tmp).toBe(root);
  expect(result.lang).toBe('en_US.UTF-8');

  const canonicalBin = await realpath(bin);

  expect(result.path).toBe(
    `${canonicalBin}:${mac ? '/opt/homebrew/bin' : '/home/linuxbrew/.linuxbrew/bin'}:${root}/.local/bin:${root}/.bun/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
  );
  expect(result.bunPath).toBe(join(canonicalBin, 'bun'));
  expect(result.path).not.toContain('/untrusted/fixture');
  expect(result.cwd).toBe(canonicalBin);
  expect(await new Response(child.stderr).text()).not.toContain('Inspector');
});

const waitForFixture = (path: string) =>
  eventually(() => Bun.file(path).exists(), { message: `Fixture did not become ready: ${path}` });

const drainingScript = `import { existsSync, renameSync, writeFileSync } from 'node:fs';
      const home = process.env.HOME;
      const write = (name, text) => {
        writeFileSync(home + '/.' + name, text);
        renameSync(home + '/.' + name, home + '/' + name);
      };
      let stopping = false;
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        process.on(signal, () => {
          stopping = true;
          write('received', signal);
        });
      }
      write('ready', String(process.pid));
      setInterval(() => {
        if (stopping && existsSync(home + '/release')) process.exit(23);
      }, 10);`;

const spawnSignalFixtures = (
  root: string,
  bin: string,
  resources: string,
  unrelatedRoot: string,
) => {
  const child = Bun.spawn([join(bin, 'launcher')], {
    env: { HOME: root },
    stdout: 'ignore',
    stderr: 'pipe',
  });

  const unrelated = Bun.spawn([process.execPath, '--no-env-file', join(resources, 'main.js')], {
    env: { HOME: unrelatedRoot },
    stdout: 'ignore',
    stderr: 'pipe',
  });

  return { child, unrelated };
};

type SignalFixtures = ReturnType<typeof spawnSignalFixtures>;

const releaseSignalFixtures = async (
  root: string,
  unrelatedRoot: string,
  { child, unrelated }: SignalFixtures,
) => {
  await Promise.all([
    writeFile(join(root, 'release'), ''),
    writeFile(join(unrelatedRoot, 'release'), ''),
  ]);

  if (child.exitCode === null) child.kill('SIGTERM');

  if (unrelated.exitCode === null) unrelated.kill('SIGTERM');

  await Promise.all([child.exited, unrelated.exited]);
};

test.each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)(
  'native launcher forwards %s only to its child and waits for its drain',
  async (signal) => {
    const { root, bin, resources } = await nativeFixture();
    const unrelatedRoot = await temporary();

    await symlink(process.execPath, join(bin, 'bun'));
    await writeFile(join(resources, 'main.js'), drainingScript);

    const fixtures = spawnSignalFixtures(root, bin, resources, unrelatedRoot);
    const { child, unrelated } = fixtures;

    try {
      await Promise.all([
        waitForFixture(join(root, 'ready')),
        waitForFixture(join(unrelatedRoot, 'ready')),
      ]);
      child.kill(signal);
      await waitForFixture(join(root, 'received'));
      expect(await readFile(join(root, 'received'), 'utf8')).toBe(signal);
      expect(await Bun.file(join(unrelatedRoot, 'received')).exists()).toBe(false);
      process.kill(child.pid, 0);
      await writeFile(join(root, 'release'), '');
      expect(await child.exited).toBe(23);
      expect(await new Response(child.stderr).text()).toBe('');
      expect(await Bun.file(join(unrelatedRoot, 'received')).exists()).toBe(false);
      process.kill(unrelated.pid, 0);
    } finally {
      await releaseSignalFixtures(root, unrelatedRoot, fixtures);
    }
  },
);

test('native launcher preserves signal exit status and supplies safe environment defaults', async () => {
  const { root, bin, resources } = await nativeFixture();

  await symlink(process.execPath, join(bin, 'bun'));
  await writeFile(
    join(resources, 'main.js'),
    `console.log(JSON.stringify({tmp:process.env.TMPDIR,service:process.env.XPC_SERVICE_NAME}));
    process.kill(process.pid, 'SIGTERM');`,
  );

  const child = Bun.spawn([join(bin, 'launcher')], {
    env: { HOME: root },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const stdout = await new Response(child.stdout).text();

  expect(await child.exited).toBe(143);
  expect(JSON.parse(stdout)).toEqual(mac ? { tmp: '/tmp', service: '' } : { tmp: '/tmp' });
  expect(await new Response(child.stderr).text()).toBe('');
});

const backendProbe = `import { dlopen, FFIType } from 'bun:ffi';
    const system = dlopen('/usr/lib/libSystem.B.dylib', {
      responsibility_get_pid_responsible_for_pid: { args: [FFIType.i32], returns: FFIType.i32 },
    });
    console.log(JSON.stringify({
      responsible: system.symbols.responsibility_get_pid_responsible_for_pid(process.pid),
      parent: process.ppid, cwd: process.cwd(), args: process.argv.slice(2),
      execArgv: process.execArgv, env: process.env,
    }));
    if (process.argv[2] === 'signal') process.kill(process.pid, 'SIGUSR2');
    process.exit(Number(process.argv[2]) || 0);`;

const keptBackend = async (
  command: (bin: string) => string[],
  code: string,
  launchd: Record<string, string> = {},
  main?: string,
) => {
  const { root, bin, resources } = await nativeFixture(main);

  await symlink(process.execPath, join(bin, 'bun'));
  await copyFile(background, join(bin, 'Visor'));
  await writeFile(join(resources, 'backend.js'), backendProbe);

  const child = Bun.spawn(
    [...command(bin), '--no-env-file', join(resources, 'backend.js'), code, 'second'],
    {
      cwd: resources,
      env: { HOME: root, PATH: '/owner/bin', OWNER: 'kept', ...launchd },
      stdout: 'pipe',
    },
  );

  const output = await new Response(child.stdout).text();

  await child.exited;

  return { child, result: JSON.parse(output), resources };
};

test.skipIf(!mac)(
  'the launcher keeps a backend as the one macOS holds responsible for it, as it was started',
  async () => {
    const { child, result, resources } = await keptBackend(
      (bin) => [join(bin, 'launcher'), '--backend'],
      '7',
    );

    expect(child.exitCode).toBe(7);
    expect(result.parent).toBe(child.pid);
    expect(result.responsible).toBe(child.pid);
    expect(result.cwd).toBe(await realpath(resources));
    expect(result.args).toEqual(['7', 'second']);
    expect(result.execArgv).toEqual(['--no-env-file']);
    expect(result.env).toMatchObject({
      HOME: expect.any(String),
      PATH: '/owner/bin',
      OWNER: 'kept',
    });
    expect(result.env.__CFBundleIdentifier).toBeUndefined();
  },
);

test.skipIf(!mac).each(['launcher', 'VisorMac'])(
  'the login agent’s program has %s, the app’s main executable, keep the backend, which ends as the backend did',
  async (main) => {
    // oxlint-disable-next-line visor/comments -- launchd names the job
    // launchd names the job it starts, as the agent's label.
    const { child, result } = await keptBackend(
      (bin) => [join(bin, 'Visor')],
      'signal',
      { XPC_SERVICE_NAME: 'dev.visor.desktop.backend' },
      main,
    );

    expect(result.parent).toBe(child.pid);
    expect(result.responsible).toBe(child.pid);
    expect(result.args).toEqual(['signal', 'second']);
    // oxlint-disable-next-line visor/comments -- launchd restarts only on the same signal
    // launchd brings a crashed backend back only when the agent's process ends by the same signal.
    expect(child.signalCode).toBe('SIGUSR2');
  },
);

test.skipIf(!mac)(
  'a backend the app started that ends by a signal ends its keeper with a code, not a crash',
  async () => {
    const { child } = await keptBackend((bin) => [join(bin, 'launcher'), '--backend'], 'signal');

    expect(child.signalCode).toBeNull();
    expect(child.exitCode).toBe(128 + constants.signals.SIGUSR2);
  },
);

test.skipIf(!mac)('a keeper passes SIGTERM to its backend and ends as it does', async () => {
  const { root, bin, resources } = await nativeFixture();
  const drained = join(root, 'drained');

  await symlink(process.execPath, join(bin, 'bun'));
  await writeFile(
    join(resources, 'backend.js'),
    `process.on('SIGTERM', () => { require('fs').writeFileSync(${JSON.stringify(drained)}, 'yes'); process.exit(0); });
    console.log('ready');
    setInterval(() => {}, 1000);`,
  );

  const child = Bun.spawn(
    [join(bin, 'launcher'), '--backend', '--no-env-file', join(resources, 'backend.js')],
    { cwd: resources, env: { HOME: root }, stdout: 'pipe' },
  );

  const reader = child.stdout.getReader();

  expect(new TextDecoder().decode((await reader.read()).value)).toBe('ready\n');
  reader.releaseLock();
  child.kill('SIGTERM');

  expect(await child.exited).toBe(0);
  expect(await readFile(drained, 'utf8')).toBe('yes');
});

test.skipIf(!mac)(
  "the launcher gives Bun the app's backend when its arguments name none, or an older one that's gone",
  async () => {
    const { root, bin, resources } = await nativeFixture();

    await copyFile(background, join(bin, 'Visor'));
    await writeFile(join(bin, 'bun'), `#!/bin/sh\nprintf '%s\\n' "$@"\n`, { mode: 0o755 });

    const backend = [
      '--aot-program-file',
      `${bin}/../Resources/app/${DESKTOP_RUNTIME.daemonProgram}`,
    ];

    const direct = Bun.spawn(
      [join(bin, 'launcher'), '--backend', '--root', root, '--resources', resources],
      { cwd: resources, env: { HOME: root }, stdout: 'pipe' },
    );

    expect(await direct.exited).toBe(0);
    expect((await new Response(direct.stdout).text()).trim().split('\n')).toEqual([
      ...backend,
      '--root',
      root,
      '--resources',
      resources,
    ]);

    const legacy = Bun.spawn(
      [
        join(bin, 'Visor'),
        '--no-env-file',
        join(resources, 'app/server/shared-backend.js'),
        DESKTOP_RUNTIME.ownerEnvironmentReady,
        '--root',
        root,
      ],
      { cwd: resources, env: { HOME: root }, stdout: 'pipe' },
    );

    expect(await legacy.exited).toBe(0);
    expect((await new Response(legacy.stdout).text()).trim().split('\n')).toEqual([
      ...backend,
      DESKTOP_RUNTIME.ownerEnvironmentReady,
      '--root',
      root,
    ]);
  },
);

test('native launcher returns exec failures and rejects a missing HOME before spawning', async () => {
  const { root, bin } = await nativeFixture();

  for (const [env, expected, message] of [
    [{ HOME: root }, 127, 'exec Bun'],
    [{}, 1, 'HOME is required'],
  ] as const) {
    const child = Bun.spawn([join(bin, 'launcher')], {
      env,
      stdout: 'ignore',
      stderr: 'pipe',
    });

    expect(await child.exited).toBe(expected);
    expect(await new Response(child.stderr).text()).toContain(message);
  }

  await writeFile(join(bin, 'bun'), 'not executable');

  const child = Bun.spawn([join(bin, 'launcher')], {
    env: { HOME: root },
    stdout: 'ignore',
    stderr: 'pipe',
  });

  expect(await child.exited).toBe(126);
  expect(await new Response(child.stderr).text()).toContain('exec Bun');
});
