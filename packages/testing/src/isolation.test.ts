import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { execFile, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
// oxlint-disable-next-line no-restricted-syntax -- The guard's own test names the real home to prove a child given it is refused; nothing is written there.
import { tmpdir, userInfo } from 'node:os';
import { delimiter, join } from 'node:path';
import tls from 'node:tls';

import { guardIsolation } from './isolation';

// The preload installed the guard; this is the same one.
const isolation = guardIsolation();
const realHome = realpathSync(userInfo().homedir);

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

describe("the owner's own visor", () => {
  // Where the owner's own visor and an outside build would be, as his shell may export them.
  const ownerCli = {
    VISOR_CLI_PATH: '/owner/bin/visor',
    VISOR_CLI_ENTRY: '/owner/src/index.ts',
    VISOR_CLI_OUT: '/owner/bin/visor',
  };

  test('is unset in a test process the preload starts, and in its children', () => {
    const root = join(import.meta.dirname, '../../..');

    const result = Bun.spawnSync(
      [process.execPath, 'test', './packages/testing/src/owner-cli.fixture.ts'],
      { cwd: root, env: { ...process.env, ...ownerCli }, stdout: 'pipe', stderr: 'pipe' },
    );

    expect(result.stderr.toString()).toContain('1 pass');
    expect(result.exitCode).toBe(0);
  });

  test('is unset in the Playwright runner and what it starts', () => {
    const script = join(folder, 'owner-runner.ts');
    const isolation = JSON.stringify(join(import.meta.dirname, 'isolation.ts'));

    writeFileSync(
      script,
      [
        `import { isolatePlaywright } from ${isolation};`,
        'isolatePlaywright();',
        "const names = ['VISOR_CLI_PATH', 'VISOR_CLI_ENTRY', 'VISOR_CLI_OUT'];",
        'const worker = Bun.spawnSync([',
        '  \'/bin/sh\', \'-c\', \'printf "%s|%s|%s" "$VISOR_CLI_PATH" "$VISOR_CLI_ENTRY" "$VISOR_CLI_OUT"\',',
        ']);',
        'console.log(JSON.stringify({ runner: names.map((name) => process.env[name] ?? null), worker: worker.stdout.toString() }));',
        "process.kill(process.pid, 'SIGTERM');",
      ].join('\n'),
    );

    const { VISOR_TEST_HOME: _, ...parent } = process.env;

    const result = Bun.spawnSync([process.execPath, script], {
      env: { ...parent, ...ownerCli, TMPDIR: folder },
    });

    expect(JSON.parse(result.stdout.toString())).toEqual({
      runner: [null, null, null],
      worker: '||',
    });
  });
});
