import { afterEach, beforeEach, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const entry = resolve(import.meta.dirname, 'index.ts');

const usageModule = pathToFileURL(
  resolve(import.meta.dirname, '../../../packages/cli-shared/src/features/ai-usage/json.ts'),
).href;

const credentials = JSON.stringify({
  anthropic: {
    type: 'oauth',
    access: 'fake-anthropic-access',
    refresh: 'fake-refresh',
    expires: 1,
  },
  'openai-codex': {
    type: 'oauth',
    access: 'fake-codex-access',
    refresh: 'fake-refresh',
    expires: 1,
  },
});

let home: string;
let authPath: string;
let preload: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'visor-usage-smoke-'));
  authPath = join(home, '.pi/agent/auth.json');
  mkdirSync(join(home, '.pi/agent'), { recursive: true });
  writeFileSync(authPath, credentials, { mode: 0o400 });
  preload = join(home, 'fake-fetch.ts');
  writeFileSync(
    preload,
    `globalThis.fetch = async (url, init) => {
      const authorization = new Headers(init?.headers).get('Authorization');
      if (url === 'https://api.anthropic.com/api/oauth/usage') return Response.json({ five_hour: { utilization: 42 } });
      if (url.startsWith('https://api.github.com/organizations/')) {
        if (authorization !== 'Bearer fake-gh-token') return new Response(null, { status: 401 });
        return Response.json({ usageItems: [{ grossQuantity: 3000 }] });
      }
      if (url !== 'https://chatgpt.com/backend-api/wham/usage') throw new Error('Unexpected network request');
      if (authorization !== 'Bearer fake-codex-access') return new Response(null, { status: 401 });
      return Response.json({ rate_limit: { primary_window: { used_percent: 25, reset_at: 2000000000 } }, rate_limit_reset_credits: { available_count: 0 } });
    };`,
  );

  // The child sees only fixture helpers, never the owner's gh, keychain or SQLite tools.
  writeFileSync(
    join(home, 'gh'),
    `#!${process.execPath} --no-env-file\nconsole.log('fake-gh-token');\n`,
    { mode: 0o700 },
  );

  // Copilot reads its org and allowance from visor's own config, which a fixture provides.
  mkdirSync(join(home, 'visor', 'personal'), { recursive: true });
  writeFileSync(
    join(home, 'visor', 'personal', 'config.json'),
    JSON.stringify({ ai_usage: { copilot_credits: { org: 'fixture-org', limit: 12000 } } }),
  );

  for (const name of ['security', 'sqlite3']) {
    writeFileSync(
      join(home, name),
      `#!${process.execPath} --no-env-file\nimport { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(home, 'helper-called'))}, 'unexpected'); process.exit(1);\n`,
      { mode: 0o700 },
    );
  }
});

afterEach(() => {
  try {
    expect(existsSync(join(home, 'helper-called'))).toBe(false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

const run = (input: string, args: string[] = []) =>
  spawnSync(
    process.execPath,
    ['--no-env-file', '--preload', preload, entry, '--ai-usage-json', ...args],
    {
      input,
      cwd: home,
      env: { HOME: home, PATH: home, XDG_CONFIG_HOME: home, TZ: 'UTC' },
      encoding: 'utf8',
      timeout: 8000,
      maxBuffer: 65536,
    },
  );

const unavailable = (family: string) => {
  const started = Date.now();
  const result = run(JSON.stringify({ protocolVersion: 2, family }));

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: 2,
    ok: false,
    error: { code: 'USAGE_UNAVAILABLE', message: 'Usage is unavailable.' },
  });
  expect(Date.now() - started).toBeLessThan(4000);
};

it('returns the Codex account without exposing or changing credentials', () => {
  const result = run(JSON.stringify({ protocolVersion: 2, family: 'codex' }));

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: true,
    account: { label: 'Codex', credentialSource: 'pi-oauth', limits: [{ percentage: 25 }] },
  });
  expect(result.stdout).not.toMatch(/fake-codex|fake-refresh|\.pi\/agent/);
  expect(readFileSync(authPath, 'utf8')).toBe(credentials);
});

it.each([
  ['unknown family', '{"protocolVersion":2,"family":"openai"}', []],
  ['an old version', '{"protocolVersion":1,"family":"codex"}', []],
  ['credential injection', '{"protocolVersion":2,"family":"codex","token":"fake-secret"}', []],
  ['oversize input', 'x'.repeat(4097), []],
  ['extra arguments', '{"protocolVersion":2,"family":"codex"}', ['--usage']],
] as const)('rejects %s with only a protocol error', (_name, input, args) => {
  const result = run(input, [...args]);

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: 2,
    ok: false,
    error: { code: 'INVALID_REQUEST', message: 'Invalid usage JSON request.' },
  });
  expect(readFileSync(authPath, 'utf8')).toBe(credentials);
});

it('reads Anthropic usage without refreshing expired auth or invoking helpers', () => {
  const result = run(JSON.stringify({ protocolVersion: 2, family: 'anthropic' }));

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: true,
    account: { label: 'Anthropic', credentialSource: 'pi-oauth', limits: [{ percentage: 42 }] },
  });
  expect(readFileSync(authPath, 'utf8')).toBe(credentials);
});

it.skipIf(process.platform === 'win32')(
  'rejects FIFO credentials promptly but still allows Copilot',
  () => {
    rmSync(authPath);

    const fifo = spawnSync('/usr/bin/mkfifo', [authPath], { encoding: 'utf8' });

    expect(fifo.error).toBeUndefined();
    expect(fifo.status).toBe(0);
    unavailable('anthropic');
    unavailable('codex');

    const result = run(JSON.stringify({ protocolVersion: 2, family: 'github-copilot' }));

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: true,
      account: { credentialSource: 'gh-cli', limits: [{ percentage: 25 }] },
    });
  },
);

it.each(['symlink', 'oversize', 'malformed'] as const)(
  'rejects %s credentials without leaking their contents',
  (kind) => {
    rmSync(authPath);

    if (kind === 'symlink') {
      symlinkSync(preload, authPath);
    } else {
      writeFileSync(authPath, kind === 'oversize' ? ' '.repeat(262145) : '{fake-secret');
    }

    unavailable('anthropic');
  },
);

it('rejects an already aborted query before accessing credentials', () => {
  chmodSync(authPath, 0o000);

  const result = spawnSync(
    process.execPath,
    [
      '--no-env-file',
      '--preload',
      preload,
      '--eval',
      `import { queryUsageJson } from ${JSON.stringify(usageModule)};
      const controller = new AbortController(); controller.abort();
      try { await queryUsageJson({protocolVersion:2,family:'codex'},{signal:controller.signal}); process.exit(2); }
      catch (error) { if (error?.name !== 'AbortError') throw error; console.log('aborted'); }`,
    ],
    {
      cwd: home,
      env: { HOME: home, PATH: home, XDG_CONFIG_HOME: home },
      encoding: 'utf8',
      timeout: 4000,
    },
  );

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout.trim()).toBe('aborted');
});

// A family switched off answers before any login or network is touched, so this runs offline.
it('reads its config.json in JSON mode and leaves out what it switches off', () => {
  writeFileSync(
    join(home, 'visor', 'personal', 'config.json'),
    JSON.stringify({ ai_usage: { copilot: false } }),
  );

  const result = run(JSON.stringify({ protocolVersion: 2, family: 'github-copilot' }));

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: 2,
    ok: true,
    family: 'github-copilot',
    account: null,
  });
});
