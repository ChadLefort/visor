import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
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

import { eventually } from '@visor/testing/eventually.fixture';

import { compileLauncher } from './compile-launcher';
import { copyProductionDependencies, linkDependencies } from './package-assets';
import { allowedResourcePath, inspectResources } from './resources';
import { LANGUAGE_SERVER } from './stage-manifest';
import { stripRouteSourcePaths } from './start-manifest';

const mac = process.platform === 'darwin';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

// clang takes a second or more, longer while the rest of the suite runs, so the launcher compiles
// once for every test here instead of once each.
let launcherDirectory: string | undefined;
let launcher = '';
// The login agent's program, which only builds on a Mac.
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

const temporary = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-native-test-'));

  directories.push(path);

  return path;
};

test('resource inventory rejects traversal, environment files, links and source paths', async () => {
  for (const path of [
    '/tmp/file',
    '../file',
    'app/.env',
    'app/.env.local',
    'app/.data/file',
    'app/.git/config',
    'C:\\secret',
    'app//file',
  ])
    expect(allowedResourcePath(path)).toBe(false);

  const root = await temporary();

  await writeFile(join(root, 'main.js'), 'export const fixture = true;');

  const files = await inspectResources(root);

  expect(files).toHaveLength(1);
  expect(files[0]?.sha256).toHaveLength(64);
  await writeFile(join(root, 'bad.js'), 'const path = "/fixture/source/private"');
  await expect(inspectResources(root, ['/fixture/source'])).rejects.toThrow('Absolute');
  await rm(join(root, 'bad.js'));
  await symlink(join(root, 'main.js'), join(root, 'linked.js'));
  await expect(inspectResources(root)).rejects.toThrow('symlink');
});

test('copies declared production closure and preserves nested dependency versions without dev packages', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  const packages = [
    ['', { name: 'fixture', dependencies: { one: '1' }, devDependencies: { dev: '1' } }],
    [
      'node_modules/one',
      { name: 'one', dependencies: { two: '2' }, optionalDependencies: { absent: '1' } },
    ],
    ['node_modules/one/node_modules/two', { name: 'two' }],
    ['node_modules/dev', { name: 'dev' }],
  ] as const;

  for (const [path, metadata] of packages) {
    const directory = join(root, path);

    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'package.json'), JSON.stringify(metadata));
    await writeFile(join(directory, 'runtime.js'), 'export const fixture = true;');
    await writeFile(join(directory, '.env'), 'FIXTURE_ONLY=1');
  }

  expect(await copyProductionDependencies(root, output)).toEqual([
    'node_modules/one',
    'node_modules/one/node_modules/two',
  ]);

  const files = await inspectResources(output);

  expect(files.some((file) => file.path.includes('dev/'))).toBe(false);
  expect(files.some((file) => file.path.includes('.env'))).toBe(false);
  expect(
    await readFile(join(output, 'node_modules/one/node_modules/two/runtime.js'), 'utf8'),
  ).toContain('fixture');
});

test('leaves out declarations, package docs and tests, but keeps licences and files packages read', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  const files = {
    'node_modules/plain/index.js': 'export {};',
    'node_modules/plain/index.d.ts': 'export {};',
    'node_modules/plain/dist/index.d.mts': 'export {};',
    'node_modules/plain/dist/runtime.ts': 'export {};',
    'node_modules/plain/README.md': 'docs',
    'node_modules/plain/CHANGELOG.md': 'changes',
    'node_modules/plain/LICENSE.md': 'licence',
    'node_modules/plain/skills/tool/SKILL.md': 'skill',
    'node_modules/plain/test/index.js': 'test',
    'node_modules/plain/lib/test/helper.js': 'runtime',
    'node_modules/@typescript/typescript-fixture/lib/lib.es5.d.ts': 'standard library',
  };

  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'fixture',
      dependencies: { plain: '1', '@typescript/typescript-fixture': '1' },
    }),
  );

  for (const name of ['plain', '@typescript/typescript-fixture']) {
    await mkdir(join(root, 'node_modules', name), { recursive: true });
    await writeFile(join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name }));
  }

  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }

  await copyProductionDependencies(root, output);

  expect((await inspectResources(output)).map((file) => file.path).sort()).toEqual([
    'node_modules/@typescript/typescript-fixture/lib/lib.es5.d.ts',
    'node_modules/@typescript/typescript-fixture/package.json',
    'node_modules/plain/LICENSE.md',
    'node_modules/plain/dist/runtime.ts',
    'node_modules/plain/index.js',
    'node_modules/plain/lib/test/helper.js',
    'node_modules/plain/package.json',
    'node_modules/plain/skills/tool/SKILL.md',
  ]);
});

test("keeps the standard library the Code view's TypeScript server loads", async () => {
  const output = join(await temporary(), 'app');

  await copyProductionDependencies(join(import.meta.dir, '../../..'), output, [LANGUAGE_SERVER]);

  expect(
    await Bun.file(join(output, `node_modules/${LANGUAGE_SERVER}/lib/lib.es5.d.ts`)).exists(),
  ).toBe(true);
});

test('leaves out bundled packages and what only they depend on', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  const packages = [
    ['node_modules/whole', { name: 'whole', dependencies: { bundled: '1', shared: '1' } }],
    ['node_modules/bundled', { name: 'bundled', dependencies: { folded: '1' } }],
    ['node_modules/folded', { name: 'folded' }],
    ['node_modules/shared', { name: 'shared' }],
  ] as const;

  for (const [path, metadata] of packages) {
    await mkdir(join(root, path), { recursive: true });
    await writeFile(join(root, path, 'package.json'), JSON.stringify(metadata));
  }

  expect(await copyProductionDependencies(root, output, ['whole', 'bundled'], ['bundled'])).toEqual(
    ['node_modules/shared', 'node_modules/whole'],
  );
});

test('does not resolve runtime built-ins as production npm dependencies', async () => {
  const root = await temporary();
  const output = join(await temporary(), 'app');

  expect(
    await copyProductionDependencies(root, output, [
      'path',
      'node:path',
      'fs/promises',
      'node:fs/promises',
      'bun',
      'bun:sqlite',
    ]),
  ).toEqual([]);
  await expect(copyProductionDependencies(root, output, ['missing-package'])).rejects.toThrow(
    'Missing production dependency: missing-package',
  );
});

test('staged workspace imports use the copied source while external packages use installed files', async () => {
  const source = await temporary();
  const project = await temporary();

  await mkdir(join(source, 'node_modules/external'), { recursive: true });
  await mkdir(join(source, 'node_modules/@visor/shared'), { recursive: true });
  await mkdir(join(project, 'packages/shared'), { recursive: true });
  await writeFile(join(source, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
  await writeFile(join(project, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
  await writeFile(
    join(project, 'packages/shared/package.json'),
    JSON.stringify({ name: '@visor/shared' }),
  );
  await writeFile(join(project, 'packages/shared/value.ts'), 'staged source');
  await writeFile(join(source, 'node_modules/external/value.js'), 'installed dependency');
  await linkDependencies(source, project);

  expect(await Bun.file(join(project, 'node_modules/@visor/shared/value.ts')).text()).toBe(
    'staged source',
  );
  expect(await Bun.file(join(project, 'node_modules/external/value.js')).text()).toBe(
    'installed dependency',
  );
});

test('workspace links follow manifest names and locations without shadowing external scope siblings', async () => {
  const source = await temporary();
  const project = await temporary();

  await mkdir(join(source, 'node_modules/@example/external'), { recursive: true });
  await mkdir(join(source, 'node_modules/ordinary'), { recursive: true });
  await mkdir(join(project, 'modules/different-directory'), { recursive: true });
  await mkdir(join(project, 'tools/command'), { recursive: true });
  await writeFile(
    join(project, 'package.json'),
    JSON.stringify({ workspaces: ['modules/*', 'tools/command'] }),
  );
  await writeFile(
    join(project, 'modules/different-directory/package.json'),
    JSON.stringify({ name: '@example/renamed' }),
  );
  await writeFile(
    join(project, 'tools/command/package.json'),
    JSON.stringify({ name: 'ordinary' }),
  );
  await writeFile(join(project, 'modules/different-directory/value.ts'), 'copied workspace');
  await writeFile(join(project, 'tools/command/value.ts'), 'copied CLI');
  await writeFile(join(source, 'node_modules/@example/external/value.ts'), 'external sibling');
  await linkDependencies(source, project);

  expect(await Bun.file(join(project, 'node_modules/@example/renamed/value.ts')).text()).toBe(
    'copied workspace',
  );
  expect(await Bun.file(join(project, 'node_modules/ordinary/value.ts')).text()).toBe('copied CLI');
  expect(await Bun.file(join(project, 'node_modules/@example/external/value.ts')).text()).toBe(
    'external sibling',
  );
});

test('the runtime route manifest keeps assets and no build machine locations across JavaScript spellings', async () => {
  for (const field of [
    'filePath: "/fixture/project/src/root.tsx"',
    "'filePath': '/fixture/project/src/root.tsx'",
  ]) {
    const code = `export const manifest = { routes: { root: { ${field}, css: ["/assets/a.css"], scripts: [{ attrs: { src: "/assets/a.js", type: "module" } }] } } };`;

    const module = await import(
      `data:text/javascript,${encodeURIComponent(await stripRouteSourcePaths(code))}`
    );

    expect(module.manifest).toEqual({
      routes: {
        root: {
          css: ['/assets/a.css'],
          scripts: [{ attrs: { src: '/assets/a.js', type: 'module' } }],
        },
      },
    });
  }
});

const nativeFixture = async () => {
  const root = await temporary();
  const bin = join(root, 'Contents/MacOS');
  const resources = join(root, 'Contents/Resources');

  await Promise.all([mkdir(bin, { recursive: true }), mkdir(resources, { recursive: true })]);
  await copyFile(launcher, join(bin, 'launcher'));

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

  // The launch's start, which the app reports its first window frame against.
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

// Each file appears whole, written beside it and renamed in, so a test that sees it can read it.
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

// Release fixture drains even when an assertion fails; never abandon a launcher child.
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
      // Still there while the child drains; the exit code below is the child's, once released.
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

// What the backend reports about itself: who macOS holds responsible for it, its parent and how it
// was started.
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
) => {
  const { root, bin, resources } = await nativeFixture();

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
    // The launcher stays its parent, and macOS judges it by the launcher, not by what started that.
    expect(result.parent).toBe(child.pid);
    expect(result.responsible).toBe(child.pid);
    expect(result.cwd).toBe(await realpath(resources));
    expect(result.args).toEqual(['7', 'second']);
    expect(result.execArgv).toEqual(['--no-env-file']);
    // The environment the app read for it, untouched.
    expect(result.env).toMatchObject({
      HOME: expect.any(String),
      PATH: '/owner/bin',
      OWNER: 'kept',
    });
    expect(result.env.__CFBundleIdentifier).toBeUndefined();
  },
);

test.skipIf(!mac)(
  'the login agent’s program has the launcher keep the backend, which ends as the backend did',
  async () => {
    // launchd names the job it starts, as the agent's label.
    const { child, result } = await keptBackend((bin) => [join(bin, 'Visor')], 'signal', {
      XPC_SERVICE_NAME: 'dev.visor.desktop.backend',
    });

    expect(result.parent).toBe(child.pid);
    expect(result.responsible).toBe(child.pid);
    expect(result.args).toEqual(['signal', 'second']);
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

// What logout and launchd send the keeper: the backend drains and the keeper ends with it.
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
