import { afterEach, expect, spyOn, test } from 'bun:test';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { bundleLayout, desktopPlatform } from '@visor/shared/build/desktop-runtime';
import { eventually } from '@visor/testing/eventually.fixture';
import lockfile from 'proper-lockfile';

import { defaultDesktopApp } from './identity';
import { installDesktop } from './install';
import { openDesktop } from './open-desktop';
import { inspectResources } from './resources';
import { describeRuntime } from './runtime-integrity';
import { verifyDesktopBundle } from './staged-bundle';

const directories: string[] = [];
const { bundle, binaries, resources } = bundleLayout(desktopPlatform());
const BUN = await readFile(process.execPath);
// A runtime that is only bytes, for an install that never starts it: copying, hashing and first
// launching the real Bun's tens of megabytes costs seconds an install.
const BYTES = new TextEncoder().encode('fixture runtime');

const backendScript = (answer = 'contract ? 200 : 500') => `
const args = process.argv.slice(2);
const at = (flag) => args[args.indexOf(flag) + 1];
const scratch = process.env.TMPDIR;
const contract =
  args[0] === '--owner-environment-ready' &&
  at('--root') === scratch + '/profile' &&
  process.env.HOME === scratch + '/home' &&
  at('--resources') === import.meta.dir.slice(0, -'/server'.length);
Bun.serve({
  hostname: '127.0.0.1',
  port: Number(at('--port')),
  fetch: () => new Response('<!doctype html>', { status: ${answer} }),
});
`;

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const fixture = async ({ launches = false } = {}) => {
  const runtime = launches ? BUN : BYTES;
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-install-test-')));

  directories.push(root);

  const home = join(root, 'home with spaces');
  const artifact = join(root, 'artifact with spaces');
  const app = join(artifact, bundle);

  await mkdir(home);
  await mkdir(join(app, binaries), { recursive: true });
  await mkdir(join(app, 'Contents'), { recursive: true });
  await mkdir(join(app, `${resources}/app/server`), { recursive: true });
  await writeFile(
    join(app, 'Contents/Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>dev.visor.desktop</string></dict></plist>',
  );
  await writeFile(join(app, `${binaries}/launcher`), '#!/bin/sh\nexit 0\n');
  await chmod(join(app, `${binaries}/launcher`), 0o755);
  await writeFile(join(app, `${binaries}/bun`), runtime);
  await chmod(join(app, `${binaries}/bun`), 0o755);
  await writeFile(
    join(app, `${resources}/build.json`),
    JSON.stringify({ visorRuntime: describeRuntime(runtime) }),
  );
  await writeFile(join(app, `${resources}/main.js`), '/* fixture host; never launched */');
  await writeFile(
    join(app, `${resources}/app/server/server.js`),
    '/* fixture server; never launched */',
  );
  await writeFile(join(app, `${resources}/app/server/shared-backend.js`), backendScript());

  const manifest = { files: await inspectResources(app) };

  await writeFile(join(artifact, 'manifest.json'), JSON.stringify(manifest));

  const isRunning = async () => false;
  const applications = join(home, 'Applications');
  const destination = defaultDesktopApp(applications);

  return {
    home,
    applications,
    app,
    artifact,
    isRunning,
    destination,
    manifest,
    register: async () => {},
    ...(launches ? {} : { smokeTest: async () => {} }),
  };
};

test.skipIf(process.platform !== 'darwin')(
  'refuses a running bundle even when its process title hides the executable path',
  async () => {
    const options = await fixture({ launches: true });

    await installDesktop(options);

    const child = Bun.spawn(
      [
        join(options.destination, `${binaries}/bun`),
        '--no-env-file',
        '-e',
        'process.title = "visor-running-fixture"; console.log("ready"); setInterval(() => {}, 1000);',
      ],
      {
        env: { HOME: options.home, USERPROFILE: options.home, PATH: '/usr/bin:/bin' },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    try {
      await child.stdout.getReader().read();
      await expect(
        // The running check is the real one. Were it to miss the process, the steps after it must
        // not reach this Mac's Launch Services or start a backend.
        installDesktop({
          applications: options.applications,
          artifact: options.artifact,
          register: async () => {},
          smokeTest: async () => {},
        }),
      ).rejects.toThrow('stop its backend (bun run backend:stop) before installing');
    } finally {
      child.kill('SIGTERM');
      await child.exited;
    }
  },
);

test('installs into an isolated test destination without creating a profile', async () => {
  const options = await fixture();
  let opens = 0;

  const opener = async (app: string) => {
    expect(app).toBe(options.destination);
    opens += 1;
  };

  const result = await installDesktop(options);

  expect(result).toEqual({ app: options.destination });
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
  expect(await readdir(options.home)).toEqual(['Applications']);
  expect(options.destination).toBe(join(options.home, 'Applications/Visor Web.app'));
  expect(await readdir(options.applications)).toEqual(['Visor Web.app']);
  expect(await inspectResources(options.app)).toEqual(options.manifest.files);
  expect(opens).toBe(0);
  expect(await openDesktop({ applications: options.applications, opener })).toEqual({
    app: options.destination,
  });
  expect(opens).toBe(1);
});

test('installs beside the native Visor.app without touching it', async () => {
  const options = await fixture();
  const native = join(options.applications, 'Visor.app/Contents/Info.plist');

  await mkdir(dirname(native), { recursive: true });
  await writeFile(native, 'native app');
  await installDesktop(options);
  expect((await readdir(options.applications)).toSorted()).toEqual(['Visor Web.app', 'Visor.app']);
  expect(await readFile(native, 'utf8')).toBe('native app');
});

test('replaces a stopped verified Visor bundle with the staged copy', async () => {
  const options = await fixture();

  await installDesktop(options);
  await writeFile(join(options.destination, `${resources}/main.js`), '/* previous version */');
  await installDesktop(options);
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
  expect(await readdir(options.applications)).toEqual(['Visor Web.app']);
});

test('replaces an earlier Visor that kept its backend somewhere else', async () => {
  const options = await fixture();

  await installDesktop(options);
  await rm(join(options.destination, `${resources}/app/server`), { recursive: true });
  await expect(verifyDesktopBundle(options.destination)).rejects.toThrow('Incomplete');
  await installDesktop(options);
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
});

test('the build waits until the lock is held and Visor is known not to be running', async () => {
  const options = await fixture();
  let builds = 0;

  const build = async () => {
    builds++;

    return options.artifact;
  };

  await expect(
    installDesktop({ ...options, artifact: build, isRunning: async () => true }),
  ).rejects.toThrow('Quit Visor');
  expect(builds).toBe(0);

  await installDesktop({ ...options, artifact: build });
  expect(builds).toBe(1);
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
});

test('an invalid staged artifact preserves the previous application and releases the lock', async () => {
  const options = await fixture();

  await installDesktop(options);
  await expect(
    installDesktop({ ...options, artifact: '/missing-fixture-artifact' }),
  ).rejects.toThrow();
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
  await installDesktop(options);
});

test('failed atomic replacement rolls back the last good bundle', async () => {
  const options = await fixture();

  await installDesktop(options);
  let moves = 0;

  await expect(
    installDesktop({
      ...options,
      move: async (from, to) => {
        moves += 1;

        if (moves === 2) throw new Error('fixture rename failure');

        await rename(from, to);
      },
    }),
  ).rejects.toThrow('fixture rename failure');
  expect(moves).toBe(3);
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
  expect(await readdir(options.applications)).toEqual(['Visor Web.app']);
});

test('rollback failure retains the previous bundle and reports its recovery path', async () => {
  const options = await fixture();

  await installDesktop(options);
  let moves = 0;

  await expect(
    installDesktop({
      ...options,
      move: async (from, to) => {
        moves += 1;

        if (moves > 1) throw new Error('fixture rename failure');

        await rename(from, to);
      },
    }),
  ).rejects.toThrow('Previous bundle retained at');

  const retained = (await readdir(options.applications)).find((name) =>
    name.startsWith('.visor-install-'),
  );

  expect(retained).toBeDefined();
  expect(
    await inspectResources(join(options.home, 'Applications', retained ?? '', 'previous.app')),
  ).toEqual(options.manifest.files);
});

test('refuses a running app without replacing or stopping it', async () => {
  const options = await fixture();

  await expect(installDesktop({ ...options, isRunning: async () => true })).rejects.toThrow(
    'Quit Visor',
  );
  expect(await readdir(options.applications)).toEqual([]);
});

test('rechecks running state after copying before replacing the last good app', async () => {
  const options = await fixture();

  await installDesktop(options);
  let checks = 0;

  await expect(
    installDesktop({ ...options, isRunning: async () => ++checks === 2 }),
  ).rejects.toThrow('Quit Visor');
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
});

test('rejects symlink application and Applications targets without changing their contents', async () => {
  const options = await fixture();
  const applications = join(options.home, 'Applications');

  await symlink(options.artifact, applications);
  await expect(installDesktop(options)).rejects.toThrow('Unsafe Applications');
  await rm(applications);
  await mkdir(applications);
  await symlink(options.app, options.destination);
  await expect(installDesktop(options)).rejects.toThrow('Unsafe application');
  expect(await inspectResources(options.app)).toEqual(options.manifest.files);
});

test.each(['unrelated.app', 'dev.visor.native'])('refuses to replace %s', async (id) => {
  const options = await fixture();

  await mkdir(options.destination, { recursive: true });
  await mkdir(join(options.destination, 'Contents'));
  await symlink('Contents', join(options.destination, 'Current'));
  await writeFile(
    join(options.destination, 'Contents/Info.plist'),
    `<plist><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>`,
  );
  await expect(installDesktop(options)).rejects.toThrow(
    process.platform === 'darwin' ? `it's another app ("${id}")` : 'Packaged symlink',
  );
  expect(await readFile(join(options.destination, 'Contents/Info.plist'), 'utf8')).toContain(id);
});

test('rejects missing, malformed or linked staging manifests and modified staged resources', async () => {
  const options = await fixture();
  const manifest = join(options.artifact, 'manifest.json');
  const elsewhere = join(options.home, 'manifest.json');

  for (const contents of ['not json', '{}', JSON.stringify({ files: 'none' })]) {
    await writeFile(manifest, contents);
    await expect(installDesktop(options)).rejects.toThrow();
  }

  await rm(manifest);
  await expect(installDesktop(options)).rejects.toThrow();
  await writeFile(elsewhere, JSON.stringify(options.manifest));
  await symlink(elsewhere, manifest);
  await expect(installDesktop(options)).rejects.toThrow('Invalid desktop staging manifest');
  await rm(manifest);
  await rm(elsewhere);
  await writeFile(manifest, JSON.stringify(options.manifest));
  await writeFile(join(options.app, `${resources}/main.js`), 'tampered fixture');
  await expect(installDesktop(options)).rejects.toThrow('differs from its manifest');
  expect(await readdir(options.applications)).toEqual([]);
});

test('concurrent installer lock is not removed or adopted', async () => {
  const options = await fixture();
  const lock = join(options.home, 'Applications/.visor-install.lock');

  await mkdir(lock, { recursive: true });
  await writeFile(join(lock, 'unrelated'), 'keep');
  await expect(installDesktop(options)).rejects.toThrow();
  expect(await readFile(join(lock, 'unrelated'), 'utf8')).toBe('keep');
});

test('an empty lock nobody has kept fresh is taken over', async () => {
  const options = await fixture();
  const lock = join(options.applications, '.visor-install.lock');

  await mkdir(lock, { recursive: true });
  await utimes(lock, new Date(0), new Date(0));
  await installDesktop(options);

  expect(await readdir(options.applications)).toEqual(['Visor Web.app']);
});

test('a fresh empty lock is left for its installer to claim', async () => {
  const options = await fixture();
  const lock = join(options.applications, '.visor-install.lock');

  await mkdir(lock, { recursive: true });
  await expect(installDesktop(options)).rejects.toThrow();
  expect(await readdir(lock)).toEqual([]);
});

test('a release failure preserves unexpected lock contents and reports the failure', async () => {
  const options = await fixture();
  const lock = join(options.applications, '.visor-install.lock');

  await expect(
    installDesktop({
      ...options,
      register: async () => {
        await writeFile(join(lock, 'unrelated'), 'keep');
      },
    }),
  ).rejects.toThrow();
  expect(await readFile(join(lock, 'unrelated'), 'utf8')).toBe('keep');
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
});

// oxlint-disable-next-line visor/comments -- proper-lockfile's refresh floor
// The most often proper-lockfile refreshes a lock.
const FASTEST_REFRESH_MS = 1000;

test('an install keeps its lock past the first refresh', async () => {
  const options = await fixture();
  const lock = join(options.applications, '.visor-install.lock');
  let checks = 0;

  await installDesktop({
    ...options,
    lockRefreshMs: FASTEST_REFRESH_MS,
    isRunning: async () => {
      if (checks++ === 0) {
        const taken = (await stat(lock)).mtimeMs;

        await eventually(async () => (await stat(lock)).mtimeMs !== taken, {
          message: 'The install lock was never refreshed.',
        });
      }

      return false;
    },
  });

  expect(await readdir(options.applications)).toEqual(['Visor Web.app']);
});

test('an install that loses its lock replaces nothing', async () => {
  const options = await fixture();

  await installDesktop(options);
  await writeFile(join(options.destination, `${resources}/main.js`), '/* previous version */');

  const previous = await inspectResources(options.destination);
  const lost = Promise.withResolvers<void>();
  const lock = lockfile.lock;

  // oxlint-disable-next-line visor/comments
  // The lock notices it's gone on its next refresh, so the smoke test outlasts that refresh.
  const locking = spyOn(lockfile, 'lock').mockImplementation((file, lockOptions) =>
    lock(file, {
      ...lockOptions,
      onCompromised: (error) => {
        lockOptions?.onCompromised?.(error);
        lost.resolve();
      },
    }),
  );

  try {
    await expect(
      installDesktop({
        ...options,
        lockRefreshMs: FASTEST_REFRESH_MS,
        smokeTest: async () => {
          await rm(join(options.applications, '.visor-install.lock'), { recursive: true });
          await lost.promise;
        },
      }),
    ).rejects.toThrow('install lock was lost');
  } finally {
    locking.mockRestore();
  }

  expect(await inspectResources(options.destination)).toEqual(previous);
});

test('a crashed installer leaves its lock to the next install once stale', async () => {
  const options = await fixture();
  const lock = join(options.applications, '.visor-install.lock');
  const module = new URL('./install.ts', import.meta.url).href;

  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '-e',
      `
        import { installDesktop } from ${JSON.stringify(module)};
        await installDesktop({
          applications: process.argv[1],
          artifact: process.argv[2],
          isRunning: async () => {
            console.log('locked');
            await new Promise(() => {});
          },
        });
      `,
      options.applications,
      options.artifact,
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  );

  try {
    expect(new TextDecoder().decode((await child.stdout.getReader().read()).value)).toContain(
      'locked',
    );
    await expect(installDesktop(options)).rejects.toThrow('Another Visor install is running');
    child.kill('SIGKILL');
    await child.exited;
    await expect(installDesktop(options)).rejects.toThrow('Another Visor install is running');
    await utimes(lock, new Date(0), new Date(0));
    await installDesktop(options);
    expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');

    await child.exited;
  }
});

test('concurrent installs cannot replace the application until the owner finishes', async () => {
  const options = await fixture();
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();

  const first = installDesktop({
    ...options,
    isRunning: async () => {
      entered.resolve();
      await finish.promise;

      return false;
    },
  });

  try {
    await entered.promise;
    await expect(installDesktop(options)).rejects.toThrow('Another Visor install is running');
  } finally {
    finish.resolve();
    await first;
  }

  await installDesktop(options);
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
});

test('explicit open propagates opener failures and does not open a missing installation', async () => {
  const options = await fixture();
  let opens = 0;

  const opener = async () => {
    opens += 1;
    throw new Error('fixture open failure');
  };

  await expect(openDesktop({ applications: options.applications, opener })).rejects.toThrow();
  expect(opens).toBe(0);
  await installDesktop(options);
  await expect(openDesktop({ applications: options.applications, opener })).rejects.toThrow(
    'fixture open failure',
  );
  expect(opens).toBe(1);
});

test('bundle verification rejects non-executable runtimes and nested symlinks', async () => {
  const options = await fixture();

  await chmod(join(options.app, `${binaries}/launcher`), 0o644);
  await expect(verifyDesktopBundle(options.app)).rejects.toThrow('Non-executable');
  await chmod(join(options.app, `${binaries}/launcher`), 0o755);
  await symlink(join(options.app, `${resources}/main.js`), join(options.app, `${resources}/link`));
  await expect(verifyDesktopBundle(options.app)).rejects.toThrow('symlink');
});

test('explicit opening refuses an Applications symlink before invoking the opener', async () => {
  const options = await fixture();
  let opened = false;

  await symlink(options.artifact, join(options.home, 'Applications'));
  await expect(
    openDesktop({
      applications: options.applications,
      opener: async () => {
        opened = true;
      },
    }),
  ).rejects.toThrow('Unsafe Applications');
  expect(opened).toBe(false);
});

test('installation consumes the artifact runtime independently of the installing Bun', async () => {
  const options = await fixture();
  const other = new TextEncoder().encode('different fixture runtime');

  await writeFile(join(options.app, `${binaries}/bun`), other);
  await writeFile(
    join(options.app, `${resources}/build.json`),
    JSON.stringify({ visorRuntime: describeRuntime(other) }),
  );
  await writeFile(
    join(options.artifact, 'manifest.json'),
    JSON.stringify({ ...options.manifest, files: await inspectResources(options.app) }),
  );
  await installDesktop({ ...options, smokeTest: async () => {} });
  expect(await Bun.file(join(options.destination, binaries, 'bun')).bytes()).toEqual(other);
});

test("a bundle's Bun must match the runtime its build recorded", async () => {
  const options = await fixture();

  await writeFile(join(options.app, `${binaries}/bun`), 'unrecorded fixture runtime');
  await writeFile(
    join(options.artifact, 'manifest.json'),
    JSON.stringify({ ...options.manifest, files: await inspectResources(options.app) }),
  );
  await expect(installDesktop(options)).rejects.toThrow('built with');
});

test('a destination created during installation is never overwritten or removed', async () => {
  const options = await fixture();
  let checks = 0;

  await expect(
    installDesktop({
      ...options,
      isRunning: async () => {
        if (++checks === 1) {
          await mkdir(options.destination);
          await writeFile(join(options.destination, 'unrelated'), 'keep');
        }

        return false;
      },
    }),
  ).rejects.toThrow('destination changed');
  expect(await readFile(join(options.destination, 'unrelated'), 'utf8')).toBe('keep');
});

test('an install stopped between its two renames gets the old app back next time', async () => {
  const options = await fixture();

  await installDesktop(options);

  const applications = join(options.home, 'Applications');
  const leftover = join(applications, '.visor-install-interrupted');

  await mkdir(leftover);
  await rename(options.destination, join(leftover, 'previous.app'));

  await expect(
    installDesktop({
      ...options,
      artifact: '/missing-fixture-artifact',
    }),
  ).rejects.toThrow();

  expect(await verifyDesktopBundle(options.destination)).toEqual(options.manifest.files);
  expect(
    (await readdir(applications)).filter((name) => name.startsWith('.visor-install-')),
  ).toEqual([]);
});

test('registration failures are reported after installing and release ownership for the next attempt', async () => {
  const options = await fixture();

  await expect(
    installDesktop({
      ...options,
      register: async () => {
        throw new Error('Launch Services failed');
      },
    }),
  ).rejects.toThrow('Launch Services failed');
  expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
  await installDesktop(options);
});

test.each(['exit', 'spawn'])(
  'stale registration cleanup %s failures warn and still register the installed app',
  async (failure) => {
    const options = await fixture();

    await installDesktop(options);

    const commands: string[][] = [];
    const spawn = Bun.spawn;
    const warn = spyOn(console, 'warn').mockImplementation(() => {});

    const registration = spyOn(Bun, 'spawn').mockImplementation(((
      ...args: Parameters<typeof Bun.spawn>
    ) => {
      const [command, spawnOptions] = args;

      if (!command[0]?.endsWith('/lsregister')) return spawn(command, spawnOptions);

      commands.push(command.slice(1));

      if (command[1] === '-u' && failure === 'spawn') throw new Error('fixture spawn failure');

      return spawn(
        [process.execPath, '--no-env-file', '-e', `process.exit(${command[1] === '-u' ? 1 : 0})`],
        spawnOptions,
      );
    }) as typeof Bun.spawn);

    try {
      const result = await installDesktop({ ...options, register: undefined });

      expect(result.app).toBe(options.destination);
      expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
      expect(await readdir(options.applications)).toEqual(['Visor Web.app']);
      expect(commands).toContainEqual(['-u', options.app]);
      expect(
        commands.some(([flag, path]) => flag === '-u' && path?.endsWith('/previous.app')),
      ).toBe(true);
      expect(commands.at(-1)).toEqual(['-f', options.destination]);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledWith(
        `Could not unregister stale Visor app at ${options.app}:`,
        expect.any(Error),
      );
    } finally {
      registration.mockRestore();
      warn.mockRestore();
    }
  },
);

const restage = async (options: Awaited<ReturnType<typeof fixture>>, backend: string) => {
  await writeFile(join(options.app, `${resources}/app/server/shared-backend.js`), backend);
  await writeFile(
    join(options.artifact, 'manifest.json'),
    JSON.stringify({ files: await inspectResources(options.app) }),
  );
};

test.each([
  ['answers 500', backendScript('500'), 'answered 500 for the first page'],
  [
    'exits without answering',
    'console.error("fixture backend failed"); process.exit(1);',
    'fixture backend failed',
  ],
])(
  'a candidate whose backend %s is refused and the installed app stays',
  async (_, backend, reason) => {
    const options = await fixture({ launches: true });

    await installDesktop(options);
    await restage(options, backend);
    await expect(installDesktop(options)).rejects.toThrow(reason);
    expect(await inspectResources(options.destination)).toEqual(options.manifest.files);
    expect(await readdir(options.applications)).toEqual(['Visor Web.app']);
  },
);

test('a smoke run that changes the candidate keeps it from being installed', async () => {
  const options = await fixture();

  await expect(
    installDesktop({
      ...options,
      smokeTest: (candidate) =>
        Bun.write(join(candidate, `${resources}/app/server/written-by-smoke-run`), 'x'),
    }),
  ).rejects.toThrow('differs from the staged bundle');
  expect(await readdir(options.applications)).toEqual([]);
});
