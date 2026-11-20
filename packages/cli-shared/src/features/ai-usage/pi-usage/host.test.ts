import { afterAll, beforeAll, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

  if (url.includes('/oauth/token'))
    return Response.json({ error: 'invalid_grant' }, { status: 400 });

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
      anthropic: { type: 'oauth', access: 'old', refresh: 'anthropic-refresh', expires: 1 },
    }),
    { mode: 0o600 },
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

  expect(host.signedIn()).toEqual(['openai-codex']);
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

  expect(await (await usageHost()).query('deepseek', AbortSignal.timeout(5000))).toBeNull();
});

it("asks for a new Anthropic sign-in once Pi can't refresh it", async () => {
  const { usageHost } = await import('./host');

  expect(await (await usageHost()).anthropicToken()).toBe('sign-in-required');
});
