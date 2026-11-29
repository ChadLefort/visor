import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { execFile, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import tls from 'node:tls';

import { forgetOwnerEnvironment, guardIsolation, realHome as ownerHome } from './isolation';

// The preload installed the guard; this is the same one.
const isolation = guardIsolation();
// The guard's own test names the real home to prove what reaches it is refused; nothing is written there.
const realHome = ownerHome();

let folder = '';
let realTools = '';

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'visor-isolation-'));
  // Like Homebrew's links: a `gh` whose file lives outside the temp folder and the checkout.
  realTools = join(folder, 'bin');
  mkdirSync(realTools);
  symlinkSync('/bin/sh', join(realTools, 'gh'));
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** What the guard refused since the last call, each matched in turn. */
const expectRefused = (...parts: string[]) =>
  expect(isolation.takeViolations()).toEqual(parts.map((part) => expect.stringContaining(part)));

describe('real CLIs', () => {
  test('refuses one by absolute path', () => {
    expect(() => Bun.spawn(['/usr/local/bin/gh', 'auth', 'status'])).toThrow('Test isolation');
    expectRefused('started the real /usr/local/bin/gh, which reaches GitHub');
  });

  test('refuses one found by name on the test process PATH', () => {
    const path = process.env.PATH;

    process.env.PATH = `${realTools}${delimiter}${path}`;

    try {
      expect(() => Bun.spawnSync(['gh', 'auth', 'status'])).toThrow('Test isolation');
    } finally {
      process.env.PATH = path;
    }

    expectRefused(`started the real ${join(realTools, 'gh')}`);
  });

  test("answers a lookup on a caller's PATH with a refusing stand-in", () => {
    const result = Bun.spawnSync(['gh', 'auth', 'status'], {
      env: { PATH: `${realTools}${delimiter}/usr/bin${delimiter}/bin` },
    });

    expect(result.exitCode).toBe(97);
    expect(result.stderr.toString()).toContain('Tests never run the real gh');
    expectRefused();
  });

  test('refuses the backend daemon without its ready flag', () => {
    expect(() =>
      Bun.spawn([process.execPath, 'apps/app/src/server/local-backend/daemon.ts']),
    ).toThrow('Test isolation');
    expectRefused('started the backend without --owner-environment-ready');
  });
});

describe('homes and Git config', () => {
  test('refuses a child given the real HOME', () => {
    expect(() => Bun.spawn(['/bin/echo'], { env: { ...process.env, HOME: realHome } })).toThrow(
      'Test isolation',
    );
    expectRefused(`gave a child the real HOME ${realHome}`);
  });

  test('refuses a Bun child given no HOME', () => {
    expect(() => Bun.spawn([process.execPath, '--version'], { env: { PATH: '/usr/bin' } })).toThrow(
      'Test isolation',
    );
    expectRefused('gave a Bun or Node child no HOME');
  });

  test("refuses a caller's own real or empty Git config", () => {
    for (const GIT_CONFIG_GLOBAL of [join(realHome, '.gitconfig'), ''])
      expect(() =>
        Bun.spawn(['/bin/echo'], { env: { ...process.env, GIT_CONFIG_GLOBAL } }),
      ).toThrow('Test isolation');

    expect(() =>
      Bun.spawn(['/bin/echo'], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '0' } }),
    ).toThrow('Test isolation');
    expectRefused(
      'gave a child no test GIT_CONFIG_GLOBAL',
      'gave a child no test GIT_CONFIG_GLOBAL',
      'gave a child no GIT_CONFIG_NOSYSTEM',
    );
  });

  // Bun alone would start it with the environment this process started with, the real HOME's.
  test('gives a child with no env of its own the test HOME', () => {
    const home = realpathSync(
      Bun.spawnSync(['/bin/sh', '-c', 'printf %s "$HOME"']).stdout.toString(),
    );

    expect(home).not.toBe(realHome);
    expect(home).toStartWith(join(realpathSync(tmpdir()), 'visor-test-home-'));
    expectRefused();
  });

  // Out of the guard's sight, Bun.$ is held by the environment it inherits, which is process.env now.
  test('gives a Bun.$ child the test HOME', async () => {
    const home = realpathSync(await Bun.$`printf %s "$HOME"`.text());

    expect(home).toStartWith(join(realpathSync(tmpdir()), 'visor-test-home-'));
  });

  test('carries the test Git config into an env built from scratch', () => {
    const result = Bun.spawnSync(
      ['/bin/sh', '-c', 'printf "%s %s" "$GIT_CONFIG_GLOBAL" "$GIT_CONFIG_NOSYSTEM"'],
      { env: { PATH: '/usr/bin:/bin' } },
    );

    expect(result.stdout.toString()).toBe('/dev/null 1');
    expectRefused();
  });
});

describe('node:child_process', () => {
  const env = { ...process.env, HOME: realHome };

  test('refuses spawn and execFile', () => {
    expect(() => spawn('/bin/echo', [], { env })).toThrow('Test isolation');
    expect(() => execFile('/bin/echo', [], { env })).toThrow('Test isolation');
    expectRefused('the real HOME', 'the real HOME');
  });

  test('refuses spawnSync, which reports it as its error', () => {
    expect(spawnSync('/usr/local/bin/gh', [], { env: process.env }).error?.message).toContain(
      'Test isolation',
    );
    expectRefused('started the real /usr/local/bin/gh');
  });
});

describe('network', () => {
  const reached = 'reached example.com; tests reach only loopback';

  test('refuses fetch and WebSocket past loopback', async () => {
    await expect(fetch('https://example.com/')).rejects.toThrow(reached);
    expect(() => new WebSocket('wss://example.com/')).toThrow(reached);
    expectRefused(`fetch ${reached}`, `WebSocket ${reached}`);
  });

  test('refuses Bun.connect past loopback', () => {
    expect(() =>
      Bun.connect({ hostname: 'example.com', port: 80, socket: { data: () => {} } }),
    ).toThrow(reached);
    expectRefused(`Bun.connect ${reached}`);
  });

  test('refuses every Node socket past loopback', () => {
    const attempts = [
      () => net.connect(80, 'example.com'),
      () => net.createConnection({ host: 'example.com', port: 80 }),
      () => new net.Socket().connect(80, 'example.com'),
      () => tls.connect(443, 'example.com'),
      () => http.get('http://example.com/'),
      () => https.get('https://example.com/'),
    ];

    for (const attempt of attempts) expect(attempt).toThrow(reached);

    expectRefused(...attempts.map(() => `a socket ${reached}`));
  });

  test('lets loopback and Unix sockets through', async () => {
    const socket = join(folder, 'fixture.sock');
    const tcp = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('tcp') });
    const unix = Bun.serve({ unix: socket, fetch: () => new Response('unix') });

    try {
      expect(await (await fetch(tcp.url)).text()).toBe('tcp');
      // The URL's host is only the request's; the socket is on this machine.
      expect(await (await fetch('http://example.com/', { unix: socket })).text()).toBe('unix');

      const connected = Promise.withResolvers<void>();
      const client = net.connect(Number(tcp.url.port), '127.0.0.1', connected.resolve);

      await connected.promise;
      client.destroy();
    } finally {
      await Promise.all([tcp.stop(true), unix.stop(true)]);
    }

    expectRefused();
  });
});

describe("the Playwright runner's home", () => {
  // A runner that makes the run's home and says where. Mid-run, it stops on SIGINT a moment later,
  // as Playwright's own handler does; before or after a run, nothing handles SIGINT.
  const startRunner = async (midRun: boolean) => {
    const script = join(folder, 'runner.ts');
    const isolation = JSON.stringify(join(import.meta.dirname, 'isolation.ts'));

    writeFileSync(
      script,
      [
        `import { isolatePlaywright } from ${isolation};`,
        'isolatePlaywright();',
        "if (process.argv[2] === 'run')",
        "  process.on('SIGINT', () => setTimeout(() => process.exit(130), 50));",
        'console.log(process.env.VISOR_TEST_HOME);',
        'setInterval(() => {}, 1000);',
      ].join('\n'),
    );

    const { VISOR_TEST_HOME: _, ...env } = process.env;

    const runner = Bun.spawn([process.execPath, script, midRun ? 'run' : 'setup'], {
      env: { ...env, TMPDIR: folder },
      stdout: 'pipe',
    });

    const reader = runner.stdout.getReader();
    let said = '';

    while (!said.includes('\n')) {
      const { value, done } = await reader.read();

      if (done) break;

      said += new TextDecoder().decode(value);
    }

    reader.releaseLock();

    return { runner, home: said.trim() };
  };

  for (const signal of ['SIGTERM', 'SIGHUP'] as const)
    test(`stops a run on ${signal} as on Ctrl-C, and removes its home`, async () => {
      const { runner, home } = await startRunner(true);

      expect(home).toStartWith(join(folder, 'visor-playwright-home-'));
      runner.kill(signal);

      expect(await runner.exited).toBe(130);
      expect(existsSync(home)).toBe(false);
    });

  test('removes its home on SIGTERM outside a run', async () => {
    const { runner, home } = await startRunner(false);

    expect(existsSync(home)).toBe(true);
    runner.kill('SIGTERM');

    expect(await runner.exited).toBe(143);
    expect(existsSync(home)).toBe(false);
  });
});

describe("the owner's environment", () => {
  // What the owner's shell exports, made up: none of it may reach a test or what it starts.
  const owner = {
    REX_SERVER: 'unix:///owner/rex/server.sock',
    REX_BLOCK: 'owner-pane',
    HERDR_ENV: '1',
    HERDR_PANE_ID: 'w1:p1',
    SSH_AUTH_SOCK: '/owner/ssh/agent.sock',
    DOCKER_HOST: 'unix:///owner/docker.sock',
    GH_TOKEN: 'owner-token',
    GITHUB_TOKEN: 'owner-token',
    JIRA_API_TOKEN: 'owner-token',
    FIRECRAWL_API_KEY: 'owner-key',
    ANTHROPIC_API_KEY: 'owner-key',
    CLAUDE_CODE_SESSION_ID: 'owner-session',
    CODEX_HOME: '/owner/.codex',
    PI_CACHE_RETENTION: 'long',
    OPENCODE_CONFIG: '/owner/opencode.json',
    AWS_PROFILE: 'owner',
    KUBECONFIG: '/owner/.kube/config',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'https://owner.example',
    VISOR_CLI_PATH: '/owner/bin/visor',
    VISOR_LOG_LEVEL: 'debug',
  };

  const ownerBin = () => join(realHome, '.local/bin');

  /** Each name of the owner's that a list of `NAME=value` lines still has. */
  const leaked = (lines: string[]) =>
    Object.keys(owner).filter((name) => lines.some((line) => line.startsWith(`${name}=`)));

  const pathOf = (lines: string[]) =>
    (lines.find((line) => line.startsWith('PATH='))?.slice(5) ?? '').split(delimiter);

  test('keeps what a run needs and unsets the rest', () => {
    const env: Record<string, string | undefined> = {
      ...owner,
      PATH: `${ownerBin()}${delimiter}/usr/bin${delimiter}/bin`,
      TZ: 'UTC',
      LC_ALL: 'C',
      CI: '1',
      SETTINGS_SCREENSHOT_DIR: '/screens',
    };

    forgetOwnerEnvironment(env);

    const { PATH, ...rest } = env;

    expect(rest).toEqual({ TZ: 'UTC', LC_ALL: 'C', CI: '1', SETTINGS_SCREENSHOT_DIR: '/screens' });
    expect(PATH?.split(delimiter)).toEqual(expect.arrayContaining(['/usr/bin', '/bin']));
    expect(PATH?.split(delimiter)).not.toContain(ownerBin());
    expect(Bun.which('bun', { PATH })).toBe(process.execPath);
  });

  // As the demo does, inheriting them from the Playwright runner.
  test('keeps refusing stand-ins already first on PATH ahead of the rest', () => {
    const refusing = join(folder, '.refusing-bin');
    const env: Record<string, string | undefined> = { PATH: `${refusing}${delimiter}/usr/bin` };

    forgetOwnerEnvironment(env);

    expect(env.PATH?.split(delimiter)[0]).toBe(refusing);
  });

  test('is gone from a test process the preload starts, and from every child it starts', () => {
    const root = join(import.meta.dirname, '../../..');

    const result = Bun.spawnSync(
      [process.execPath, 'test', './packages/testing/src/owner-environment.fixture.ts'],
      {
        cwd: root,
        env: {
          ...process.env,
          ...owner,
          PATH: `${ownerBin()}${delimiter}${process.env.PATH}`,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    expect(result.stderr.toString()).toContain('1 pass');

    const said = /^environment: (.+)$/m.exec(result.stdout.toString())?.[1] ?? '{}';
    const report = JSON.parse(said) as Record<string, string[]>;

    expect(Object.keys(report)).toEqual(['process', 'spawn', 'childProcess', 'shell']);

    for (const lines of Object.values(report)) {
      expect(leaked(lines)).toEqual([]);
      expect(pathOf(lines)).not.toContain(ownerBin());
    }
  });

  test('is gone from the Playwright runner and what it starts', () => {
    const script = join(folder, 'owner-runner.ts');
    const isolation = JSON.stringify(join(import.meta.dirname, 'isolation.ts'));

    writeFileSync(
      script,
      [
        `import { isolatePlaywright } from ${isolation};`,
        'isolatePlaywright();',
        'const lines = (env: Record<string, string | undefined>) => Object.entries(env).map(([name, value]) => `${name}=${value}`);',
        "const worker = Bun.spawnSync(['/usr/bin/env']).stdout.toString().split('\\n');",
        'console.log(JSON.stringify({ runner: lines(process.env), worker }));',
        "process.kill(process.pid, 'SIGTERM');",
      ].join('\n'),
    );

    const { VISOR_TEST_HOME: _, ...parent } = process.env;

    const result = Bun.spawnSync([process.execPath, script], {
      env: { ...parent, ...owner, TMPDIR: folder },
    });

    const { runner, worker } = JSON.parse(result.stdout.toString()) as Record<string, string[]>;

    expect([leaked(runner ?? []), leaked(worker ?? [])]).toEqual([[], []]);
  });
});

describe('files in the real home', () => {
  // Nothing by these names is there, so a guard that let them through would fail, not write.
  const missing = () => join(realHome, '.visor-isolation-probe', 'settings.json');

  test('refuses reading or writing one through node:fs, by any import', async () => {
    expect(() => readFileSync(missing())).toThrow('Test isolation');
    expect(() => writeFileSync(missing(), '{}')).toThrow('Test isolation');
    await expect(readFile(missing())).rejects.toThrow('Test isolation');
    expectRefused(
      `readFileSync reached ${missing()} in the real home`,
      'writeFileSync reached',
      'readFile reached',
    );
  });

  test('refuses one through Bun.file', () => {
    expect(() => Bun.file(join(realHome, '.claude', 'settings.json'))).toThrow('Test isolation');
    expectRefused('Bun.file reached');
  });

  test("reads a link's target from the link's own folder", () => {
    const link = join(folder, 'relative-link');

    symlinkSync('./bin', link);
    expect(() => symlinkSync(join(realHome, '.claude'), join(folder, 'owner-link'))).toThrow(
      'Test isolation',
    );
    expectRefused('symlinkSync reached');
  });

  test('lets a lookup find nothing there, as module and config lookups walk up through it', () => {
    expect(existsSync(missing())).toBe(false);
    expectRefused();
  });
});

describe('Unix sockets', () => {
  const unmade = 'which no test made';

  // A path that was there before the test, as a real service's socket is; nothing listens on it.
  test("refuses one that was there before the test, a real service's", async () => {
    const socket = '/etc/hosts';

    await expect(fetch('http://localhost/', { unix: socket })).rejects.toThrow(unmade);
    expect(() => net.connect(socket)).toThrow(unmade);
    expect(() => Bun.connect({ unix: socket, socket: { data: () => {} } })).toThrow(unmade);
    expect(() => new WebSocket(`ws+unix://${socket}:/control`)).toThrow(unmade);
    expectRefused(
      `fetch reached the Unix socket`,
      'a socket reached the Unix socket',
      'Bun.connect reached the Unix socket',
      'WebSocket reached the Unix socket',
    );
  });

  // As the Rex bridge links the real socket into the temp folder, for a path with no spaces.
  test('refuses one linked from a folder the test made', () => {
    const link = join(folder, 'linked.sock');

    symlinkSync('/etc/hosts', link);

    expect(() => net.connect(link)).toThrow(unmade);
    expectRefused('a socket reached the Unix socket');
  });

  test("lets one through that isn't there, which reaches nothing", async () => {
    const gone = join(folder, 'gone', 'rex.sock');

    await expect(fetch('http://localhost/', { unix: gone })).rejects.toThrow();
    expectRefused();
  });
});

describe("the owner's own Visor", () => {
  test('refuses its ports on loopback', async () => {
    await expect(fetch('http://127.0.0.1:3141/api/health')).rejects.toThrow(
      "where the owner's own Visor backend listens",
    );
    expect(() => net.connect(3142, '127.0.0.1')).toThrow(
      "where the owner's own Visor demo listens",
    );
    expectRefused('fetch reached port 3141', 'a socket reached port 3142');
  });
});

describe('the desktop and the keychain', () => {
  test('refuses the keychain through Bun.secrets', () => {
    expect(() => Bun.secrets.get({ service: 'visor', name: 'owner' })).toThrow(
      'Bun.secrets reached the keychain',
    );
    expectRefused('Bun.secrets reached the keychain');
  });

  test('refuses desktop tools, and answers Rex, Herdr and tmux by name with a stand-in', () => {
    expect(() => Bun.spawn(['/usr/bin/osascript', '-e', 'beep'])).toThrow('apps on the desktop');
    expectRefused('started the real /usr/bin/osascript');

    for (const tool of ['rex', 'herdr', 'tmux']) {
      const result = Bun.spawnSync([tool, 'list']);

      expect(result.exitCode).toBe(97);
      expect(result.stderr.toString()).toContain(`Tests never run the real ${tool}`);
    }

    expectRefused();
  });
});
