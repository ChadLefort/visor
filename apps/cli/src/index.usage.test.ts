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

import { PROVIDER_USAGE_PROTOCOL_VERSION as VERSION } from '@visor/shared/models/provider-usage';

const entry = resolve(import.meta.dirname, 'index.ts');

const usageModule = pathToFileURL(
  resolve(import.meta.dirname, '../../../packages/cli-shared/src/features/ai-usage/json.ts'),
).href;

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

const codexAccess = jwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'fake-account' } });

// Pi's sign-ins: Anthropic's expired, so Pi refreshes it, and Codex's still good.
const credentials = JSON.stringify({
  anthropic: {
    type: 'oauth',
    access: 'fake-anthropic-access',
    refresh: 'fake-refresh',
    expires: 1,
  },
  'openai-codex': {
    type: 'oauth',
    access: codexAccess,
    refresh: 'fake-codex-refresh',
    expires: Date.now() + 86_400_000,
    accountId: 'fake-account',
  },
});

let home: string;
let authPath: string;
let preload: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'visor-usage-smoke-'));
  authPath = join(home, '.pi/agent/auth.json');
  mkdirSync(join(home, '.pi/agent'), { recursive: true });
  writeFileSync(authPath, credentials, { mode: 0o600 });
  preload = join(home, 'fake-fetch.ts');
  writeFileSync(
    preload,
    `globalThis.fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      const authorization = new Headers(init?.headers).get('Authorization');
      if (url.endsWith('/oauth/token')) return Response.json({ access_token: 'fake-renewed-access', refresh_token: 'fake-renewed-refresh', expires_in: 28800 });
      if (url === 'https://api.anthropic.com/api/oauth/usage') {
        if (authorization !== 'Bearer fake-renewed-access') return new Response(null, { status: 401 });
        return Response.json({ five_hour: { utilization: 42 } });
      }
      if (url !== 'https://chatgpt.com/backend-api/wham/usage') throw new Error('Unexpected network request ' + url);
      if (authorization !== 'Bearer ${codexAccess}') return new Response(null, { status: 401 });
      return Response.json({ rate_limit: { primary_window: { used_percent: 25, limit_window_seconds: 18000, reset_at: 2000000000 } } });
    };`,
  );

  // The child sees only fixture helpers, never the owner's keychain or SQLite tools.
  mkdirSync(join(home, 'visor', 'default'), { recursive: true });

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
  const result = run(JSON.stringify({ protocolVersion: VERSION, family }));

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: VERSION,
    ok: false,
    error: { code: 'USAGE_UNAVAILABLE', message: 'Usage is unavailable.' },
  });
  expect(Date.now() - started).toBeLessThan(4000);
};

it("returns the Codex sign-in's account through pi-usage without exposing or changing credentials", () => {
  const result = run(JSON.stringify({ protocolVersion: VERSION, family: 'openai-codex' }));

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: true,
    account: {
      label: 'Codex',
      credentialSource: 'pi',
      limits: [{ label: '5-hour limit', percentage: 25 }],
    },
  });
  expect(result.stdout).not.toMatch(/fake-|h\.ey|\.pi\/agent/);
  expect(readFileSync(authPath, 'utf8')).toBe(credentials);
});

it.each([
  ['unknown family', JSON.stringify({ protocolVersion: VERSION, family: 'codex' }), []],
  ['an old version', JSON.stringify({ protocolVersion: VERSION - 1, family: 'openai-codex' }), []],
  [
    'credential injection',
    JSON.stringify({ protocolVersion: VERSION, family: 'openai-codex', token: 'fake-secret' }),
    [],
  ],
  ['oversize input', 'x'.repeat(4097), []],
  [
    'extra arguments',
    JSON.stringify({ protocolVersion: VERSION, family: 'openai-codex' }),
    ['--usage'],
  ],
] as const)('rejects %s with only a protocol error', (_name, input, args) => {
  const result = run(input, [...args]);

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: VERSION,
    ok: false,
    error: { code: 'INVALID_REQUEST', message: 'Invalid usage JSON request.' },
  });
  expect(readFileSync(authPath, 'utf8')).toBe(credentials);
});

it("reads Pi's Anthropic sign-in with the token Pi renews and saves, invoking no helpers", () => {
  const result = run(JSON.stringify({ protocolVersion: VERSION, family: 'anthropic' }));

  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: true,
    account: { label: 'Anthropic', credentialSource: 'pi-oauth', limits: [{ percentage: 42 }] },
  });
  expect(result.stdout).not.toMatch(/fake-/);
  expect(JSON.parse(readFileSync(authPath, 'utf8')).anthropic).toMatchObject({
    access: 'fake-renewed-access',
    refresh: 'fake-renewed-refresh',
  });
});

it.skipIf(process.platform === 'win32')('rejects FIFO credentials promptly', () => {
  rmSync(authPath);

  const fifo = spawnSync('/usr/bin/mkfifo', [authPath], { encoding: 'utf8' });

  expect(fifo.error).toBeUndefined();
  expect(fifo.status).toBe(0);
  unavailable('anthropic');
  unavailable('openai-codex');
});

it.each(['symlink', 'oversize', 'malformed'] as const)(
  'reads no account from %s credentials, without leaking their contents',
  (kind) => {
    rmSync(authPath);

    if (kind === 'symlink') {
      symlinkSync(preload, authPath);
    } else {
      writeFileSync(authPath, kind === 'oversize' ? ' '.repeat(262145) : '{fake-secret');
    }

    const result = run(JSON.stringify({ protocolVersion: VERSION, family: 'anthropic' }));

    // Pi can't read a sign-in from it, so there's no account, and nothing of the file shows.
    expect(result.status).toBe(0);
    expect(result.stdout).not.toMatch(/fake-|globalThis/);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, account: null });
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
      try { await queryUsageJson({protocolVersion:${VERSION},family:'openai-codex'},{signal:controller.signal}); process.exit(2); }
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
    join(home, 'visor', 'default', 'config.json'),
    JSON.stringify({ ai_usage: { anthropic: false } }),
  );

  const result = run(JSON.stringify({ protocolVersion: VERSION, family: 'anthropic' }));

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: VERSION,
    ok: true,
    family: 'anthropic',
    account: null,
  });
});
