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

const children = new Set<Bun.Subprocess>();

afterEach(() => {
  for (const child of children) child.kill();

  children.clear();

  try {
    expect(existsSync(join(home, 'helper-called'))).toBe(false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// oxlint-disable-next-line visor/comments
// Spawned without blocking, so a child that hangs runs into the test's own timeout.
const runBun = async (args: string[], input?: string) => {
  const child = Bun.spawn([process.execPath, '--no-env-file', '--preload', preload, ...args], {
    cwd: home,
    env: { HOME: home, PATH: home, XDG_CONFIG_HOME: home, TZ: 'UTC' },
    stdin: input === undefined ? 'ignore' : new Blob([input]),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  children.add(child);

  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { stdout, stderr, status };
};

const run = (input: string, args: string[] = []) =>
  runBun([entry, '--ai-usage-json', ...args], input);

const unavailable = async (family: string) => {
  const result = await run(JSON.stringify({ protocolVersion: VERSION, family }));

  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: VERSION,
    ok: false,
    error: { code: 'USAGE_UNAVAILABLE', message: 'Usage is unavailable.' },
  });
};

it("returns the Codex sign-in's account through pi-usage without exposing or changing credentials", async () => {
  const result = await run(JSON.stringify({ protocolVersion: VERSION, family: 'openai-codex' }));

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
] as const)('rejects %s with only a protocol error', async (_name, input, args) => {
  const result = await run(input, [...args]);

  expect(result.status).toBe(1);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: VERSION,
    ok: false,
    error: { code: 'INVALID_REQUEST', message: 'Invalid usage JSON request.' },
  });
  expect(readFileSync(authPath, 'utf8')).toBe(credentials);
});

it("reads Pi's Anthropic sign-in with the token Pi renews and saves, invoking no helpers", async () => {
  const result = await run(JSON.stringify({ protocolVersion: VERSION, family: 'anthropic' }));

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

it('rejects FIFO credentials promptly', async () => {
  rmSync(authPath);

  const fifo = spawnSync('/usr/bin/mkfifo', [authPath], { encoding: 'utf8' });

  expect(fifo.error).toBeUndefined();
  expect(fifo.status).toBe(0);
  await unavailable('anthropic');
  await unavailable('openai-codex');
});

it.each(['symlink', 'oversize', 'malformed'] as const)(
  'reads no account from %s credentials, without leaking their contents',
  async (kind) => {
    rmSync(authPath);

    if (kind === 'symlink') {
      symlinkSync(preload, authPath);
    } else {
      writeFileSync(authPath, kind === 'oversize' ? ' '.repeat(262_145) : '{fake-secret');
    }

    const result = await run(JSON.stringify({ protocolVersion: VERSION, family: 'anthropic' }));

    expect(result.status).toBe(0);
    expect(result.stdout).not.toMatch(/fake-|globalThis/);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, account: null });
  },
);

it('rejects an already aborted query before accessing credentials', async () => {
  chmodSync(authPath, 0o000);

  const result = await runBun([
    '--eval',
    `import { queryUsageJson } from ${JSON.stringify(usageModule)};
    const controller = new AbortController(); controller.abort();
    try { await queryUsageJson({protocolVersion:${VERSION},family:'openai-codex'},{signal:controller.signal}); process.exit(2); }
    catch (error) { if (error?.name !== 'AbortError') throw error; console.log('aborted'); }`,
  ]);

  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout.trim()).toBe('aborted');
});

it('reads its config.json in JSON mode and leaves out what it switches off', async () => {
  writeFileSync(
    join(home, 'visor', 'default', 'config.json'),
    JSON.stringify({ ai_usage: { anthropic: false } }),
  );

  const result = await run(JSON.stringify({ protocolVersion: VERSION, family: 'anthropic' }));

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    protocolVersion: VERSION,
    ok: true,
    family: 'anthropic',
    account: null,
  });
});
