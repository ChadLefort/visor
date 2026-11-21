import { afterAll, beforeAll, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '../../../env.fixture';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;
const requests: { url: string; init?: RequestInit }[] = [];
let folder = '';

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const hour = 3_600_000;

const codexUsage = {
  plan_type: 'plus',
  rate_limit: {
    primary_window: { used_percent: 25, limit_window_seconds: 18_000, reset_at: 1_900_000_000 },
    secondary_window: { used_percent: 60, limit_window_seconds: 604_800 },
  },
  credits: { has_credits: true, balance: 12 },
};

// Only fixture answers: a Codex usage reading, and a refresh Anthropic turns down.
const answer = (url: string) => {
  if (url === 'https://chatgpt.com/backend-api/wham/usage') return Response.json(codexUsage);

  if (url === 'https://api.anthropic.com/api/oauth/usage')
    return Response.json({
      five_hour: { utilization: 10 },
      extra_usage: {
        is_enabled: true,
        currency: 'USD',
        decimal_places: 2,
        used_credits: 12000,
        monthly_limit: 50000,
      },
    });

  if (url === 'https://api.anthropic.com/api/oauth/profile')
    return Response.json({
      account: { email: 'work@example.com' },
      organization: { name: 'Work' },
    });

  // xAI turns its refresh down for good; GitHub can't be reached just now.
  if (url.includes('/oauth/token') || url.includes('/oauth2/token'))
    return Response.json({ error: 'invalid_grant' }, { status: 400 });

  if (url.includes('copilot_internal/v2/token')) throw new TypeError('fetch failed');

  return new Response('{}', { status: 404 });
};

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'visor-pi-usage-'));
  process.env.PI_CODING_AGENT_DIR = folder;

  await writeFile(
    join(folder, 'auth.json'),
    JSON.stringify({
      'openai-codex': {
        type: 'oauth',
        access: jwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'account' } }),
        refresh: 'codex-refresh',
        expires: Date.now() + hour,
        accountId: 'account',
      },
      anthropic: {
        type: 'oauth',
        access: 'sk-ant-oat-fixture',
        refresh: 'anthropic-refresh',
        expires: Date.now() + hour,
      },
      xai: { type: 'oauth', access: 'xai-old', refresh: 'xai-refresh', expires: 1 },
      'github-copilot': { type: 'oauth', access: 'gh-old', refresh: 'gh-refresh', expires: 1 },
    }),
    { mode: 0o600 },
  );

  // The owner's own Pi setup, none of which the usage session may start: an extension, a listed
  // one and an MCP server, each leaving a mark if it runs.
  const mark = (name: string) => join(folder, `ran-${name}`);

  const extension = (name: string) =>
    `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(mark(name))}, 'x'); export default () => {};`;

  await mkdir(join(folder, 'extensions'));
  await writeFile(join(folder, 'extensions', 'found.ts'), extension('found'));
  await writeFile(join(folder, 'listed.ts'), extension('listed'));
  await writeFile(
    join(folder, 'settings.json'),
    JSON.stringify({ extensions: [join(folder, 'listed.ts')] }),
  );
  await writeFile(
    join(folder, 'mcp.json'),
    JSON.stringify({
      mcpServers: {
        fixture: {
          command: process.execPath,
          args: ['-e', `require('fs').writeFileSync(${JSON.stringify(mark('mcp'))}, 'x')`],
        },
      },
    }),
  );

  globalThis.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);

      requests.push({ url, init });

      return answer(url);
    },
    { preconnect: originalFetch.preconnect },
  );
});

afterAll(async () => {
  const { closeUsageHost } = await import('./host');

  await closeUsageHost();
  globalThis.fetch = originalFetch;
  restoreEnv(originalEnv);
  await rm(folder, { recursive: true, force: true });
});

it('reads a provider through pi-usage in a session of its own, never following a redirect', async () => {
  const { usageHost } = await import('./host');
  const host = await usageHost();

  expect(host.signedIn()).toEqual(['openai-codex', 'github-copilot', 'xai']);
  // Claude extra usage is on for an owner who hasn't chosen, as a work account is billed by it.
  expect(JSON.parse(await readFile(join(folder, 'pi-usage.json'), 'utf8'))).toMatchObject({
    anthropicExtraUsage: true,
  });

  const result = await host.query('openai-codex', AbortSignal.timeout(5000));

  expect(result).toMatchObject({
    id: 'openai-codex',
    status: 'success',
    readings: [{ label: 'Credits', value: 12, unit: 'count' }],
  });
  expect(result?.limits.map(({ label, percentage }) => [label, percentage])).toEqual([
    ['5-hour limit', 25],
    ['Weekly limit', 60],
  ]);

  const usage = requests.filter(({ url }) => url.includes('wham/usage'));

  // The session's own model isn't one pi-usage reads, so only the request asked for went out.
  expect(usage).toHaveLength(1);
  expect(usage[0]?.init?.redirect).toBe('error');
  expect(requests.some(({ url }) => url.includes('codex/models'))).toBe(false);
});

it('has no account for a provider without a credential', async () => {
  const { usageHost } = await import('./host');

  expect(await (await usageHost()).query('fireworks', AbortSignal.timeout(5000))).toBeNull();
});

it("starts none of the owner's extensions or MCP servers, and leaves nothing in its folder", async () => {
  const { usageHost } = await import('./host');

  await usageHost();
  await Bun.sleep(200);

  for (const name of ['found', 'listed', 'mcp'])
    expect(existsSync(join(folder, `ran-${name}`))).toBe(false);

  expect(await readdir(join(tmpdir(), 'visor-usage'))).toEqual([]);
});

it('leaves fetches outside the usage session as they were', async () => {
  const { usageHost } = await import('./host');

  await usageHost();
  await fetch('https://chatgpt.com/backend-api/wham/usage');

  expect(requests.at(-1)?.init?.redirect).toBeUndefined();
});

it('asks to sign in again only for a refresh turned down for good', async () => {
  const { usageHost } = await import('./host');
  const host = await usageHost();

  expect(await host.query('xai', AbortSignal.timeout(5000))).toMatchObject({
    status: 'error',
    signInRequired: true,
  });

  const unreachable = await host.query('github-copilot', AbortSignal.timeout(5000));

  expect(unreachable).toMatchObject({ status: 'error', errorReason: 'network' });
  expect(unreachable?.signInRequired).toBeUndefined();
});

it("reads Anthropic's usage once for the plan windows and Claude extra usage both", async () => {
  const { usageHost } = await import('./host');
  const host = await usageHost();
  const reads = () => requests.filter(({ url }) => url.endsWith('/api/oauth/usage')).length;
  const before = reads();

  expect(await host.anthropicToken()).toEqual({ token: 'sk-ant-oat-fixture' });
  await host.run(() =>
    fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: { Authorization: 'Bearer sk-ant-oat-fixture' },
    }),
  );
  expect(await host.extraUsage(AbortSignal.timeout(5000))).toEqual({
    used: 120,
    remaining: 380,
    limit: 500,
    unit: 'currency',
    currency: 'USD',
  });
  expect(reads() - before).toBe(1);
});
