import { afterEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { pathAsSet } from '@visor/testing/isolation/isolation';

import { daemonFile } from './control';
import type { BackendClient } from './control';
import {
  backendEnvironment,
  bundledKeeper,
  ensureBackend,
  readBackendEnvironment,
  refreshBackendEnvironment,
  spawnDaemon,
} from './launch';

const roots: string[] = [];

const client: BackendClient = {
  origin: 'http://127.0.0.1:3141',
  instanceId: 'fixture',
  pid: process.pid,
  claimSession: async () => ({ claim: 'private', expiresAt: Date.now() + 60_000 }),
  shutdown: async () => {},
  share: async () => ({ state: 'off' as const }),
  unshare: async () => ({ state: 'off' as const }),
  sharingStatus: async () => ({ state: 'off' as const }),
  appearance: async () => DEFAULT_APPEARANCE,
  chooseTheme: async () => DEFAULT_APPEARANCE,
  instances: async () => {
    throw new Error('No instances check here.');
  },
  instanceList: async () => {
    throw new Error('No instance list here.');
  },
  signInInstance: async () => undefined,
  usage: async () => [],
  reportLaunch: async () => {},
  paneHost: async () => undefined,
  paneSeen: async () => {},
  mcpClients: async () => [],
  createMcpClient: async () => {
    throw new Error('unused');
  },
  revokeMcpClient: async () => false,
  newRelease: async () => undefined,
};

const fixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-launch-')));

  roots.push(root);
  await chmod(root, 0o700);

  return { root, resourcesPath: join(root, 'Visor.app'), daemonPath: join(root, 'daemon.ts') };
};

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

test('joins only a verified owner without spawning or creating a log', async () => {
  const options = await fixture();
  let spawns = 0;

  expect(
    await ensureBackend(options, {
      connect: async () => client,
      spawn: () => {
        spawns += 1;
      },
    }),
  ).toBe(client);
  expect(spawns).toBe(0);
  expect(await Bun.file(join(options.root, 'backend.log')).exists()).toBe(false);
});

test('waits for the winning verified owner and preserves paths with spaces', async () => {
  const options = await fixture();
  let attempts = 0;
  let spawns = 0;

  expect(
    await ensureBackend(options, {
      connect: async ({ root }) => {
        expect(root).toBe(options.root);
        attempts += 1;

        return attempts >= 3 ? client : undefined;
      },
      spawn: (input) => {
        spawns += 1;
        expect(input.resourcesPath).toBe(options.resourcesPath);
        expect(input.log).toBeGreaterThan(0);
      },
    }),
  ).toBe(client);
  expect(spawns).toBe(1);
});

test('waits for a backend that holds the profile instead of starting a second one', async () => {
  const options = await fixture();
  let attempts = 0;
  let spawns = 0;

  expect(
    await ensureBackend(options, {
      connect: async () => {
        attempts += 1;

        return attempts >= 3 ? client : undefined;
      },
      held: async () => true,
      spawn: () => {
        spawns += 1;
      },
    }),
  ).toBe(client);
  expect(spawns).toBe(0);
});

const passTime = () => {
  const start = performance.now();
  let passed = 0;

  const now = spyOn(performance, 'now').mockImplementation(() => start + passed);

  return {
    aMinute: () => {
      passed += 60_000;
    },
    [Symbol.dispose]: () => now.mockRestore(),
  };
};

test('keeps waiting for a starting backend when the clock jumps a minute', async () => {
  const options = await fixture();
  let attempts = 0;

  try {
    expect(
      await ensureBackend(options, {
        connect: async () => {
          attempts += 1;
          setSystemTime(new Date(Date.now() + 60_000));

          return attempts >= 4 ? client : undefined;
        },
        spawn: () => {},
      }),
    ).toBe(client);
  } finally {
    setSystemTime();
  }
});

test('names the silent backend holding the profile when it never answers', async () => {
  const options = await fixture();
  using time = passTime();
  let spawns = 0;

  await expect(
    ensureBackend(options, {
      connect: async () => {
        time.aMinute();

        return undefined;
      },
      held: async () => true,
      spawn: () => {
        spawns += 1;
      },
    }),
  ).rejects.toThrow('holds this profile but does not answer');

  expect(spawns).toBe(0);
});

test('startup timeout is bounded and never adopts an arbitrary HTTP listener', async () => {
  const options = await fixture();
  using time = passTime();

  await expect(
    ensureBackend(options, {
      connect: async () => {
        time.aMinute();

        return undefined;
      },
      spawn: () => {},
    }),
  ).rejects.toThrow('did not become available');
});

test('failed async spawn rejects before discovery polling', async () => {
  const options = await fixture();
  let connects = 0;

  await expect(
    ensureBackend(options, {
      connect: async () => {
        connects += 1;

        return undefined;
      },
      spawn: async () => {
        throw new Error('fixture launch failure');
      },
    }),
  ).rejects.toThrow('fixture launch failure');
  expect(connects).toBe(1);
});

test('a backend that cannot start rejects immediately with a static error and does not poll', async () => {
  const options = await fixture();
  let connects = 0;

  await expect(
    ensureBackend(options, {
      connect: async () => {
        connects += 1;

        return undefined;
      },
      spawn: spawnDaemon({ account: async () => ({ username: 'owner', home: options.root }) }),
    }),
  ).rejects.toThrow(
    'Backend process could not start. Check the runtime executable and resource directory.',
  );
  expect(connects).toBe(1);
});

test('rejects unsafe logs and never writes through a symlink', async () => {
  const options = await fixture();
  const target = join(options.root, 'unrelated');

  await writeFile(target, 'untouched');
  await symlink(target, join(options.root, 'backend.log'));
  await expect(
    ensureBackend(options, { connect: async () => undefined, spawn: () => {} }),
  ).rejects.toThrow();
  expect(await readFile(target, 'utf8')).toBe('untouched');
});

// A process that has already ended, as an outdated backend's is once it stops.
const endedPid = async () => {
  const child = Bun.spawn(['true']);

  await child.exited;

  return child.pid;
};

test.each([
  ['found here', false],
  ['the window already reached', true],
])(
  'a backend %s from an earlier install of the same app gives way to this one',
  async (_, passed) => {
    const options = await fixture();

    await writeFile(options.daemonPath, 'old');

    const before = await daemonFile(options.daemonPath);

    await rm(options.daemonPath);
    // A different size, since Linux can hand the new file the old one's inode within the same millisecond.
    await writeFile(options.daemonPath, 'newer');

    let stopped = 0;
    let spawns = 0;
    let probes = 0;

    const outdated: BackendClient = {
      ...client,
      pid: await endedPid(),
      ...(before ? { daemon: before } : {}),
      shutdown: async () => {
        stopped += 1;
      },
    };

    const fresh = { ...client, instanceId: 'fresh' };

    expect(
      await ensureBackend(options, {
        ...(passed ? { running: outdated } : {}),
        connect: async () => {
          probes += 1;

          return spawns ? fresh : outdated;
        },
        spawn: () => {
          spawns += 1;
        },
      }),
    ).toBe(fresh);
    expect([stopped, spawns, probes]).toEqual([1, 1, passed ? 1 : 2]);
  },
);

test('a backend whose files an upgrade removed gives way to the new version', async () => {
  const options = await fixture();

  await writeFile(options.daemonPath, 'new');

  let stopped = 0;
  let spawned = false;

  const removed: BackendClient = {
    ...client,
    pid: await endedPid(),
    daemon: { path: join(options.root, '0.1.0/daemon.ts'), file: '1:1:1' },
    shutdown: async () => {
      stopped += 1;
    },
  };

  const fresh = { ...client, instanceId: 'fresh' };

  expect(
    await ensureBackend(options, {
      connect: async () => (spawned ? fresh : removed),
      spawn: () => {
        spawned = true;
      },
    }),
  ).toBe(fresh);
  expect(stopped).toBe(1);
});

test('a newer backend whose files are gone keeps serving', async () => {
  const options = await fixture();

  await writeFile(options.daemonPath, 'older');
  await writeFile(
    join(options.root, 'build.json'),
    JSON.stringify({ visorBuild: { version: '0.1.0', commit: 'a'.repeat(40) } }),
  );

  const newer: BackendClient = {
    ...client,
    build: '0.2.0 (abc123def)',
    daemon: { path: join(options.root, '0.2.0/daemon.ts'), file: '1:1:1' },
    shutdown: async () => {
      throw new Error('should not stop');
    },
  };

  expect(
    await ensureBackend(options, {
      connect: async () => newer,
      spawn: () => {
        throw new Error('should not spawn');
      },
    }),
  ).toBe(newer);
});

test('a backend run from elsewhere keeps serving', async () => {
  const options = await fixture();
  const checkout = join(options.root, 'checkout.ts');

  await writeFile(options.daemonPath, 'app');
  await writeFile(checkout, 'edited since it started');

  const stay = {
    shutdown: async () => {
      throw new Error('should not stop');
    },
  };

  const elsewhere: BackendClient = {
    ...client,
    ...stay,
    daemon: { path: checkout, file: '1:1:1' },
  };

  expect(
    await ensureBackend(options, {
      connect: async () => elsewhere,
      spawn: () => {
        throw new Error('should not spawn');
      },
    }),
  ).toBe(elsewhere);
});

test('an outdated backend that refuses to stop fails clearly instead of serving a stale page', async () => {
  const options = await fixture();

  await writeFile(options.daemonPath, 'app');

  const current = await daemonFile(options.daemonPath);

  if (!current) throw new Error('Missing fixture daemon.');

  const refusing: BackendClient = {
    ...client,
    daemon: { ...current, file: 'older' },
    shutdown: async () => {
      throw new Error('Local backend operation was denied or shutdown is blocked.');
    },
  };

  await expect(
    ensureBackend(options, {
      connect: async () => refusing,
      spawn: () => {
        throw new Error('should not spawn');
      },
    }),
  ).rejects.toThrow('The previous backend could not stop');
});

const writeReadyDaemon = async (options: Awaited<ReturnType<typeof fixture>>, ready: string) => {
  await mkdir(options.resourcesPath);
  await writeFile(join(options.resourcesPath, '.env'), 'DURABLE_DAEMON_DOTENV=bad');
  await writeFile(
    options.daemonPath,
    `
    await Bun.write(${JSON.stringify(ready)}, JSON.stringify({
      args: process.argv.slice(2), env: process.env,
      noEnv: process.execArgv.includes('--no-env-file')
    }));
  `,
  );
};

const withUntrustedPath = async (run: () => Promise<unknown>) => {
  const inherited = {
    PATH: process.env.PATH,
    USER: process.env.USER,
    LOGNAME: process.env.LOGNAME,
  };

  process.env.PATH = '/untrusted/inherited/toolchain';
  delete process.env.USER;
  delete process.env.LOGNAME;

  try {
    await run();
  } finally {
    for (const [name, value] of Object.entries(inherited)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
};

test('detached daemon receives no inherited secrets or dotenv, and argv preserves spaces', async () => {
  const paths = await fixture();
  const options = { ...paths, resourcesPath: join(paths.root, 'Visor app') };
  const ready = join(options.root, 'ready.json');

  await writeReadyDaemon(options, ready);

  const owner = { username: 'owner', home: options.root };
  const ownerHome = owner.home;

  await withUntrustedPath(() =>
    ensureBackend(options, {
      connect: async () => ((await Bun.file(ready).exists()) ? client : undefined),
      spawn: spawnDaemon({ account: async () => owner }),
    }),
  );

  const result = await Bun.file(ready).json();

  expect(result.args).toEqual(['--root', options.root, '--resources', options.resourcesPath]);
  expect(result.noEnv).toBe(true);
  expect(result.env.HOME).toBe(ownerHome);
  expect(pathAsSet(result.env.PATH)).toBe(
    [
      dirname(process.execPath),
      join(ownerHome, '.local/bin'),
      '/opt/homebrew/bin',
      ...(process.platform === 'linux' ? ['/home/linuxbrew/.linuxbrew/bin'] : []),
      '/usr/local/bin',
      join(ownerHome, '.bun/bin'),
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    ].join(':'),
  );

  expect(result.env.PATH).not.toContain('/untrusted/inherited/toolchain');
  expect(result.env.DURABLE_DAEMON_DOTENV).toBeUndefined();
  expect(result.env.BUN_OPTIONS).toBeUndefined();
  expect(result.env.JIRA_API_TOKEN).toBeUndefined();
  expect(result.env.USER).toBe(owner.username);
});

test('launch environment requires absolute home and runtime paths', () => {
  const account = { username: 'owner', home: '/fixture/home' };

  expect(() => backendEnvironment({ ...account, home: 'relative' })).toThrow();
  expect(() => backendEnvironment(account, 'relative-bun')).toThrow();
});

test("the app's bundled CLIs come last on the PATH, after any the owner installed", () => {
  const env = backendEnvironment(
    { username: 'owner', home: '/fixture/home' },
    '/fixture/bun',
    {},
    { tools: '/Applications/Visor.app/Contents/Resources/app/bin' },
  );

  expect(env.PATH.split(':').at(-1)).toBe('/Applications/Visor.app/Contents/Resources/app/bin');
  expect(env.PATH.indexOf('/fixture/home/.local/bin')).toBeLessThan(
    env.PATH.indexOf('/Applications'),
  );
  expect(env.VISOR_BUNDLED_TOOLS).toBe('/Applications/Visor.app/Contents/Resources/app/bin');
});

test('launch environment carries the account and language a login would, and nothing else', () => {
  const env = backendEnvironment(
    { username: 'owner', home: '/fixture/home', shell: '/bin/zsh' },
    '/fixture/bun',
    { LANG: 'en_US.UTF-8', LC_ALL: 'bad value; rm', JIRA_API_TOKEN: 'secret' },
  );

  expect(Object.keys(env).sort()).toEqual([
    'HOME',
    'LANG',
    'LOGNAME',
    'PATH',
    'SHELL',
    'TMPDIR',
    'USER',
  ]);
  expect(env).toMatchObject({
    USER: 'owner',
    LOGNAME: 'owner',
    SHELL: '/bin/zsh',
    LANG: 'en_US.UTF-8',
  });
});

test('a backend started with the environment the launcher read skips its login shell', async () => {
  const options = await fixture();
  const ready = join(options.root, 'ready.json');

  await writeReadyDaemon(options, ready);

  const owner = { username: 'owner', home: options.root };
  const environment = { HOME: owner.home, PATH: '/owner/bin:/usr/bin:/bin', OWNER_FIXTURE: 'kept' };

  await ensureBackend(options, {
    connect: async () => ((await Bun.file(ready).exists()) ? client : undefined),
    spawn: spawnDaemon({ account: async () => owner, environment: Promise.resolve(environment) }),
  });

  const result = await Bun.file(ready).json();

  // When the launcher spawned it, so the backend's log can say how long it took to start.
  expect(result.args[0]).toMatch(/^--owner-environment-ready=at\d{13}$/);
  expect(result.args.slice(1)).toEqual([
    '--root',
    options.root,
    '--resources',
    options.resourcesPath,
  ]);
  expect(result.env.OWNER_FIXTURE).toBe('kept');
  expect(pathAsSet(result.env.PATH)).toStartWith('/owner/bin:/usr/bin:/bin');
});

test("a login shell the launcher couldn't read is left to the backend's first process", async () => {
  const options = await fixture();
  const ready = join(options.root, 'ready.json');

  await writeReadyDaemon(options, ready);

  const environment = Promise.reject(new Error('fixture login shell failed'));

  // As the launcher does, so the failure waits for the backend's start.
  environment.catch(() => {});

  await ensureBackend(options, {
    connect: async () => ((await Bun.file(ready).exists()) ? client : undefined),
    spawn: spawnDaemon({
      account: async () => ({ username: 'owner', home: options.root }),
      environment,
    }),
  });

  const result = await Bun.file(ready).json();

  expect(result.args).toEqual(['--root', options.root, '--resources', options.resourcesPath]);
  expect(result.env.HOME).toBe(options.root);
});

test('a keeper is started with the daemon’s command and environment, and runs it itself', async () => {
  const options = await fixture();
  const ready = join(options.root, 'ready.txt');
  const keeper = join(options.root, 'launcher');

  await mkdir(options.resourcesPath);
  await writeFile(keeper, `#!/bin/sh\nprintf '%s\\n' "$OWNER_FIXTURE" "$@" > '${ready}'\n`, {
    mode: 0o700,
  });

  const environment = { HOME: options.root, PATH: '/owner/bin', OWNER_FIXTURE: 'kept' };

  await ensureBackend(options, {
    connect: async () => ((await Bun.file(ready).exists()) ? client : undefined),
    spawn: spawnDaemon({
      account: async () => ({ username: 'owner', home: options.root }),
      environment: Promise.resolve(environment),
      keeper,
    }),
  });

  const [owner, ...args] = (await readFile(ready, 'utf8')).trimEnd().split('\n');

  expect(owner).toBe('kept');
  expect(args[0]).toBe('--backend');
  expect(args.slice(1, 3)).toEqual(['--no-env-file', options.daemonPath]);
  expect(args[3]).toMatch(/^--owner-environment-ready=at\d{13}$/);
  expect(args.slice(4)).toEqual(['--root', options.root, '--resources', options.resourcesPath]);
});

test("a checkout's compiled backend runs directly, and a keeper is told which program to run", async () => {
  const options = await fixture();
  const binary = join(options.root, 'visor-backend');
  const ready = join(options.root, 'ready.txt');
  const environment = { HOME: options.root, PATH: '/owner/bin' };

  await mkdir(options.resourcesPath);
  await writeFile(binary, `#!/bin/sh\nprintf '%s\\n' "$@" > '${ready}'\n`, { mode: 0o700 });

  await ensureBackend(
    { ...options, daemonPath: binary },
    {
      connect: async () => ((await Bun.file(ready).exists()) ? client : undefined),
      spawn: spawnDaemon({
        account: async () => ({ username: 'owner', home: options.root }),
        environment: Promise.resolve(environment),
      }),
    },
  );

  const directArgs = (await readFile(ready, 'utf8')).trimEnd().split('\n');

  expect(directArgs[0]).toMatch(/^--owner-environment-ready=at\d{13}$/);
  expect(directArgs.slice(1)).toEqual([
    '--root',
    options.root,
    '--resources',
    options.resourcesPath,
  ]);

  const keeperReady = join(options.root, 'keeper-ready.txt');
  const keeper = join(options.root, 'launcher');
  const program = join(options.root, 'visor-backend.aot');

  await writeFile(keeper, `#!/bin/sh\nprintf '%s\\n' "$@" > '${keeperReady}'\n`, { mode: 0o700 });

  await ensureBackend(
    { ...options, daemonPath: program },
    {
      connect: async () => ((await Bun.file(keeperReady).exists()) ? client : undefined),
      spawn: spawnDaemon({
        account: async () => ({ username: 'owner', home: options.root }),
        environment: Promise.resolve(environment),
        keeper,
      }),
    },
  );

  const keeperArgs = (await readFile(keeperReady, 'utf8')).trimEnd().split('\n');

  expect(keeperArgs.slice(0, 3)).toEqual(['--backend', '--aot-program-file', program]);
  expect(keeperArgs[3]).toMatch(/^--owner-environment-ready=at\d{13}$/);
  expect(keeperArgs.slice(4)).toEqual([
    '--root',
    options.root,
    '--resources',
    options.resourcesPath,
  ]);
});

test("the launcher reads the owner's environment as the backend's first process would", async () => {
  const options = await fixture();
  const shell = join(options.root, 'shell');

  await writeFile(
    shell,
    `#!${process.execPath} --no-env-file
const given = { home: process.env.HOME, user: process.env.USER, shell: process.env.SHELL, args: process.argv.slice(2) };
require('node:fs').writeFileSync(Number(process.argv[3].split('>&')[1]), Buffer.from('HOME=' + process.env.HOME + '\\0PATH=/owner/bin\\0GIVEN=' + JSON.stringify(given) + '\\0'));`,
    { mode: 0o700 },
  );

  const environment = await readBackendEnvironment(options, async () => ({
    username: 'owner',
    home: options.root,
    shell,
  }));

  expect(environment.PATH).toBe('/owner/bin');
  expect(JSON.parse(environment.GIVEN ?? '')).toEqual({
    home: options.root,
    user: 'owner',
    shell,
    args: ['-lic', expect.stringMatching(/^\/usr\/bin\/env -0 >&\d+$/)],
  });
});

test('reading the shell again sets what changed on this process, and only says how many', async () => {
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin', HOME: '/Users/owner', KEPT: 'yes' };

  const changed = await refreshBackendEnvironment(
    async () => ({
      PATH: '/opt/homebrew/bin:/usr/bin',
      HOME: '/Users/owner',
      JIRA_API_TOKEN: 'secret-from-profile',
    }),
    env,
  );

  expect(changed).toBe(2);
  expect(env).toEqual({
    PATH: '/opt/homebrew/bin:/usr/bin',
    HOME: '/Users/owner',
    KEPT: 'yes',
    JIRA_API_TOKEN: 'secret-from-profile',
  });
});

test("bundledKeeper is the Mac bundle's own executable, whatever else the bundle carries", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-keeper-')));

  roots.push(root);

  const bundle = async (name: string, executable?: string) => {
    const contents = join(root, name, 'Contents');
    const macOs = join(contents, 'MacOS');

    await mkdir(macOs, { recursive: true });
    await writeFile(join(macOs, 'launcher'), '#!/bin/sh\n', { mode: 0o700 });
    await writeFile(join(macOs, 'bun'), '#!/bin/sh\n', { mode: 0o700 });

    if (executable) {
      await writeFile(join(macOs, executable), '#!/bin/sh\n', { mode: 0o700 });
      await writeFile(
        join(contents, 'Info.plist'),
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>${executable}</string></dict></plist>
`,
      );
    }

    return {
      bun: join(macOs, 'bun'),
      executable: join(macOs, executable ?? 'launcher'),
    };
  };

  const electrobun = await bundle('Visor.app', 'launcher');
  const native = await bundle('Released.app', 'VisorMac');
  const unbundled = await bundle('Loose.app');

  expect(await bundledKeeper(electrobun.bun, 'linux')).toEqual({});
  expect(await bundledKeeper(unbundled.bun, 'darwin')).toEqual({});

  if (process.platform === 'darwin') {
    expect(await bundledKeeper(electrobun.bun, 'darwin')).toEqual({
      keeper: electrobun.executable,
    });
    expect(await bundledKeeper(native.bun, 'darwin')).toEqual({ keeper: native.executable });
  }
});
