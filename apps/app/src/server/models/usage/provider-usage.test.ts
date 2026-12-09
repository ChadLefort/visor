import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import type { AgentStatus } from '@visor/shared/chats/conversation';
import {
  PROVIDER_USAGE_LABELS,
  PROVIDER_USAGE_PROTOCOL_VERSION,
  providerUsageFamily,
  ProviderUsageSnapshotSchema,
} from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod';

import { createProviderUsage } from './provider-usage';
import { OutdatedCliError } from './provider-usage-protocol';

const validSnapshot = (value: unknown) => z.validate(ProviderUsageSnapshotSchema, value);
const AgentStatusSchema = ConversationSnapshotSchema.shape.agent;
const isAgentStatus = (value: unknown) => z.validate(AgentStatusSchema, value);

const account = (): ProviderUsageAccount => ({
  label: 'Codex',
  credentialSource: 'pi',
  status: 'success',
  observedAt: '2026-01-01T00:00:00.000Z',
  cacheAgeMs: 0,
  stale: false,
  limits: [
    {
      label: '5-hour limit',
      kind: 'window',
      percentage: 45,
      percentageMeaning: 'used',
      resetLabel: '01-02 3:00 PM',
      resetAt: null,
    },
  ],
});

const selection = { provider: 'openai-codex' };

type Usage = ReturnType<typeof createProviderUsage>;

const settled = (usage: Usage, input: { provider: string } = selection) =>
  eventually(() => usage.readSnapshot(input).state !== 'loading');

const codexProtocolTests = () => {
  test.each(['openai', 'openai-codex'] as const)(
    'reads %s as its own account',
    async (provider) => {
      let calls = 0;

      const usage = createProviderUsage({
        transport: async (request) => {
          calls++;
          expect(request).toEqual({
            protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
            family: provider,
          });

          return { ...account(), label: PROVIDER_USAGE_LABELS[provider] };
        },
      });

      for (let index = 0; index < 10; index++) {
        usage.readSnapshot({ provider });
      }

      await settled(usage, { provider });

      const snapshot = usage.readSnapshot({ provider });

      expect(snapshot).toMatchObject({
        state: 'ready',
        providerId: provider,
        family: provider,
        label: 'Provider account limits',
      });
      expect(snapshot.account).toMatchObject({
        label: PROVIDER_USAGE_LABELS[provider],
        credentialSource: 'pi',
      });
      expect(calls).toBe(1);
      await usage.close();
    },
  );
};

const readAgainTests = () => {
  test('reads again, in the background, only the providers already read, once their wait is over', async () => {
    let now = 0;
    const requests: string[] = [];

    const usage = createProviderUsage({
      ttlMs: 60_000,
      now: () => now,
      transport: async (request) => {
        requests.push(request.family);

        return account();
      },
    });

    usage.readAgain();
    expect(requests).toEqual([]);
    usage.readSnapshot(selection);
    await settled(usage);
    usage.readAgain();
    expect(requests).toEqual(['openai-codex']);
    now = 60_000;
    usage.readAgain();
    await eventually(() => requests.length > 1);
    expect(requests).toEqual(['openai-codex', 'openai-codex']);
    await usage.close();
  });
};

const singleflightTests = () => {
  test('returns loading immediately and singleflights snapshot reads until the TTL', async () => {
    let now = 0;
    let calls = 0;
    let complete: (account: ProviderUsageAccount | null) => void = () => {};

    const usage = createProviderUsage({
      ttlMs: 60_000,
      now: () => now,
      transport: async () => {
        calls++;

        return new Promise((resolve) => {
          complete = resolve;
        });
      },
    });

    expect(usage.readSnapshot(selection)).toMatchObject({
      state: 'loading',
      account: null,
      label: 'Provider account limits',
    });

    for (let i = 0; i < 100; i++) {
      usage.readSnapshot(selection);
    }

    await eventually(() => calls > 0);
    expect(calls).toBe(1);
    complete(account());
    await settled(usage);

    const ready = usage.readSnapshot(selection);

    expect(ready.state).toBe('ready');
    expect(ready.account?.label).toBe('Codex');
    now = 59_999;
    expect(usage.readSnapshot(selection).cacheAgeMs).toBe(59_999);
    expect(calls).toBe(1);
    now = 60_000;
    expect(usage.readSnapshot(selection)).toMatchObject({ state: 'loading', stale: true });

    for (let i = 0; i < 100; i++) {
      usage.readSnapshot(selection);
    }

    await eventually(() => calls > 1);
    expect(calls).toBe(2);
    complete(account());
    await settled(usage);
    await usage.close();
  });
};

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const usageDirectory = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-usage-'));

  directories.push(dir);

  return dir;
};

const restartTests = () => {
  test('keeps the last good reading across a restart while new reads fail', async () => {
    const dir = await usageDirectory();
    const cacheFile = join(dir, 'provider-usage.json');
    let now = 1000;

    const first = createProviderUsage({
      cacheFile,
      now: () => now,
      transport: async () => account(),
    });

    first.readSnapshot(selection);
    await settled(first);
    await first.close();
    now = 61_000;

    const restarted = createProviderUsage({
      cacheFile,
      now: () => now,
      transport: async () => {
        throw new Error('Rate limited');
      },
    });

    expect(restarted.readSnapshot(selection)).toMatchObject({
      state: 'loading',
      account: { limits: [{ percentage: 45 }] },
    });
    await settled(restarted);

    expect(restarted.readSnapshot(selection)).toMatchObject({
      state: 'ready',
      stale: true,
      cacheAgeMs: 60_000,
      account: { stale: true, limits: [{ percentage: 45 }] },
    });
    await restarted.close();
  });

  test('ignores readings saved before usage had one account, and replaces them', async () => {
    const dir = await usageDirectory();
    const cacheFile = join(dir, 'provider-usage.json');

    // How readings were saved while a provider could have several accounts.
    await writeFile(
      cacheFile,
      JSON.stringify({
        'openai-codex:*': {
          snapshot: {
            state: 'ready',
            providerId: 'openai-codex',
            family: 'openai-codex',
            label: 'Provider account limits',
            accounts: [
              {
                ...account(),
                accountId: 'a'.repeat(24),
                label: 'Work Codex account 1',
                source: 'work',
                identity: 'unverified',
              },
            ],
            observedAt: '2026-01-01T00:00:00.000Z',
            cacheAgeMs: 0,
            stale: false,
          },
          receivedAt: 1000,
        },
      }),
    );

    const usage = createProviderUsage({ cacheFile, transport: async () => account() });

    expect(usage.readSnapshot(selection)).toMatchObject({ state: 'loading', account: null });
    await settled(usage);
    expect(usage.readSnapshot(selection)).toMatchObject({
      state: 'ready',
      account: { label: 'Codex' },
    });
    expect(Object.keys(JSON.parse(await readFile(cacheFile, 'utf8')))).toEqual(['openai-codex']);
    await usage.close();
  });
};

const staleFailureTests = () => {
  test('retains stale limits after sanitized failures instead of substituting zero', async () => {
    let now = 0;
    let failure = false;
    let calls = 0;

    const usage = createProviderUsage({
      ttlMs: 60_000,
      now: () => now,
      transport: async () => {
        calls++;

        if (failure) {
          throw new Error('secret /private/auth.json email@example.com');
        }

        return account();
      },
    });

    usage.readSnapshot(selection);
    await settled(usage);
    failure = true;
    now = 60_000;
    usage.readSnapshot(selection);
    await settled(usage);

    const stale = usage.readSnapshot(selection);

    expect(stale).toMatchObject({ state: 'ready', stale: true, cacheAgeMs: 60_000 });
    expect(stale.account).toMatchObject({ stale: true, cacheAgeMs: 60_000 });
    expect(stale.account?.limits[0]?.percentage).toBe(45);
    expect(JSON.stringify(stale)).not.toMatch(/secret|private|example.com/);
    expect(calls).toBe(2);
    await usage.close();
  });
};

const backoffTests = () => {
  test('waits longer after each failed read so a rate-limited provider can recover', async () => {
    let now = 0;
    let calls = 0;
    let failing = true;

    const usage = createProviderUsage({
      ttlMs: 60_000,
      now: () => now,
      transport: async () => {
        calls++;

        if (failing) {
          throw new Error('HTTP 429');
        }

        return account();
      },
    });

    const readAt = async (time: number) => {
      now = time;
      usage.readSnapshot(selection);
      await settled(usage);
    };

    await readAt(0);
    await readAt(60_000);
    expect(calls).toBe(1);
    await readAt(120_000);
    expect(calls).toBe(2);
    await readAt(300_000);
    expect(calls).toBe(2);
    failing = false;
    await readAt(360_000);
    expect(calls).toBe(3);
    await readAt(420_000);
    expect(calls).toBe(4);
    await usage.close();
  });
};

const cacheKeyTests = () => {
  test('uses a cache key per provider and aborts outstanding requests on close', async () => {
    const requests: unknown[] = [];
    const signals: AbortSignal[] = [];

    const usage = createProviderUsage({
      transport: async (request, signal) => {
        requests.push(request);
        signals.push(signal);

        return new Promise(() => {});
      },
    });

    usage.readSnapshot(selection);
    usage.readSnapshot({ provider: 'openai' });
    await eventually(() => requests.length > 1);
    expect(requests).toEqual([
      { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family: 'openai-codex' },
      { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family: 'openai' },
    ]);
    void usage.close();
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(usage.readSnapshot(selection)).toMatchObject({
      state: 'unavailable',
      reason: 'closed',
      providerId: selection.provider,
      family: 'openai-codex',
    });
  });
};

const boundaryTests = () => {
  test('deadlines even an injected transport that ignores cancellation and cools down failures', async () => {
    let calls = 0;
    let aborted = false;

    const usage = createProviderUsage({
      deadlineMs: 5,
      transport: async (_request, signal) => {
        calls++;
        signal.addEventListener('abort', () => {
          aborted = true;
        });

        return new Promise(() => {});
      },
    });

    // Each read while one is out joins it, so this asks only once however long the deadline takes.
    await eventually(() => usage.readSnapshot(selection).state !== 'loading');

    expect(usage.readSnapshot(selection)).toMatchObject({
      state: 'error',
      account: null,
      stale: false,
    });
    expect(calls).toBe(1);
    expect(aborted).toBe(true);
    void usage.close();
  });

  test('does not expose mutable cache objects or invent successful empty quotas', async () => {
    const usage = createProviderUsage({
      transport: async () => account(),
    });

    usage.readSnapshot(selection);
    await settled(usage);

    const first = usage.readSnapshot(selection);
    const limit = first.account?.limits[0];

    if (limit) {
      limit.percentage = 0;
    }

    expect(usage.readSnapshot(selection).account?.limits[0]?.percentage).toBe(45);
    await usage.close();

    const missing = createProviderUsage({ transport: async () => null });

    missing.readSnapshot(selection);
    await settled(missing);
    expect(missing.readSnapshot(selection)).toMatchObject({ state: 'unavailable', account: null });
    await missing.close();
  });
};

describe('Provider usage observations', () => {
  test('automatically reads supported providers and never queries demo, unknown or custom-compatible providers', async () => {
    let calls = 0;

    const transport = async () => {
      calls++;

      return null;
    };

    const usage = createProviderUsage({ transport });

    for (const provider of ['custom-openai', 'openai-compatible', 'sdlc-demo', 'unknown']) {
      expect(providerUsageFamily(provider)).toBeNull();
      expect(usage.readSnapshot({ provider }).state).toBe('unavailable');
    }

    expect(usage.readSnapshot(selection).state).toBe('loading');
    await settled(usage);
    expect(calls).toBe(1);
    expect(usage.readSnapshot(selection)).toMatchObject({
      state: 'unavailable',
      reason: 'account-not-configured',
    });
    await usage.close();
  });

  codexProtocolTests();
  olderInstanceTests();
  outdatedCliTests();
  transientTests();
  readAgainTests();
  singleflightTests();
  restartTests();
  staleFailureTests();
  backoffTests();
  cacheKeyTests();
  boundaryTests();
});

const agentRoundtrip = (provider: string, providerUsage: ProviderUsageSnapshot): unknown => {
  const agent: AgentStatus = {
    model: {
      provider,
      id: 'fixture',
      name: 'Fixture',
      contextWindow: 1000,
      thinkingLevels: ['off'],
    },
    thinkingLevel: 'off',
    fast: false,
    context: { tokens: null, window: 1000, estimated: true },
    quota: { reason: 'Pi quota is unavailable.' },
    providerUsage,
  };

  // oxlint-disable-next-line react-doctor/no-json-parse-stringify-clone, unicorn/prefer-structured-clone -- the round trip is the point: this is what the client receives
  return JSON.parse(JSON.stringify(agent));
};

const FAMILY_LABELS = PROVIDER_USAGE_LABELS;

const familyProviders = ['openai', 'openai-codex', 'anthropic', 'claude-code', 'github-copilot'];

const readPinned = async (usage: Usage, provider: string) => {
  const loading = usage.readSnapshot({ provider });

  expect(loading).toMatchObject({
    state: 'loading',
    providerId: provider,
    family: providerUsageFamily(provider),
    account: null,
  });
  expect(isAgentStatus(agentRoundtrip(provider, loading))).toBe(true);
  await settled(usage, { provider });

  const ready = usage.readSnapshot({ provider });

  expect(ready.state).toBe('ready');
  expect(validSnapshot(ready)).toBe(true);
  expect(isAgentStatus(agentRoundtrip(provider, ready))).toBe(true);

  return ready;
};

const expectFamilyLabel = (provider: string, ready: ProviderUsageSnapshot) => {
  if (provider === 'anthropic') {
    expect(ready.account?.label).toBe('Anthropic');

    // Claude Code's login is its own family, never an Anthropic account.
    const claudeCode = ready.account && { ...ready.account, label: 'Claude Code' };

    expect(validSnapshot({ ...ready, account: claudeCode })).toBe(false);
  }

  if (provider === 'claude-code') {
    expect(ready.account?.label).toBe('Claude Code');
  }
};

const expectCodexOnlyForOpenAi = (codex: ProviderUsageSnapshot) => {
  expect(isAgentStatus(agentRoundtrip('anthropic', codex))).toBe(false);
  expect(isAgentStatus(agentRoundtrip('openai', codex))).toBe(false);
  expect(validSnapshot({ ...codex, providerId: 'openai' })).toBe(false);
  expect(validSnapshot({ ...codex, label: 'Account limits' })).toBe(false);

  for (const invalid of [
    { ...codex, providerId: 'anthropic' },
    { ...codex, providerId: 'anthropic', family: 'anthropic' },
    { ...codex, providerId: 'openai', family: 'openai' },
  ]) {
    expect(validSnapshot(invalid)).toBe(false);
  }
};

const transientTests = () => {
  test('keeps the last good limits through a failure that may pass, saying why', async () => {
    let now = 0;
    let failing = false;

    const usage = createProviderUsage({
      ttlMs: 60_000,
      now: () => now,
      transport: async () =>
        failing
          ? {
              ...account(),
              status: 'error',
              errorCode: 'USAGE_UNAVAILABLE',
              errorReason: 'network',
              limits: [],
            }
          : account(),
    });

    usage.readSnapshot(selection);
    await settled(usage);
    failing = true;
    now = 60_000;
    usage.readSnapshot(selection);
    await settled(usage);

    const snapshot = usage.readSnapshot(selection);

    expect(snapshot).toMatchObject({
      state: 'ready',
      account: {
        status: 'success',
        stale: true,
        errorReason: 'network',
        limits: [{ percentage: 45 }],
      },
    });
    expect(validSnapshot(snapshot)).toBe(true);
    await usage.close();
  });
};

const outdatedCliTests = () => {
  test('says plainly that the visor is too old, instead of keeping old readings as out of date', async () => {
    const usage = createProviderUsage({
      transport: async () => {
        throw new OutdatedCliError('/opt/old/visor');
      },
    });

    usage.readSnapshot(selection);
    await settled(usage);

    const snapshot = usage.readSnapshot(selection);

    expect(snapshot).toMatchObject({
      state: 'unavailable',
      reason: 'cli-outdated',
      cliPath: '/opt/old/visor',
      account: null,
      stale: false,
    });
    expect(validSnapshot(snapshot)).toBe(true);
    await usage.close();
  });

  test('replaces a reading kept from before a restart with the first fresh one', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'visor-usage-restore-'));
    const cacheFile = join(dir, 'provider-usage.json');
    const old = { ...account(), observedAt: '2026-01-01T00:00:00.000Z' };

    await writeFile(
      cacheFile,
      JSON.stringify({
        'openai-codex': {
          receivedAt: 1,
          snapshot: {
            state: 'ready',
            providerId: 'openai-codex',
            family: 'openai-codex',
            label: 'Provider account limits',
            account: old,
            observedAt: old.observedAt,
            cacheAgeMs: 0,
            stale: false,
          },
        },
      }),
    );

    const fresh = { ...account(), observedAt: '2026-02-01T00:00:00.000Z' };
    const usage = createProviderUsage({ cacheFile, transport: async () => fresh });

    expect(usage.readSnapshot(selection)).toMatchObject({
      stale: true,
      observedAt: old.observedAt,
    });
    await settled(usage);

    expect(usage.readSnapshot(selection)).toMatchObject({
      state: 'ready',
      stale: false,
      observedAt: fresh.observedAt,
      account: { stale: false, observedAt: fresh.observedAt },
    });
    await usage.close();
    await rm(dir, { recursive: true, force: true });
  });
};

const olderInstanceTests = () => {
  test('an instance on the older usage protocol reads as having no usage, keeping the rest of its status', () => {
    const parsed = AgentStatusSchema.parse({
      model: {
        provider: 'openai',
        id: 'fixture',
        name: 'Fixture',
        contextWindow: 1000,
        thinkingLevels: ['off'],
      },
      thinkingLevel: 'off',
      fast: false,
      context: { tokens: null, window: 1000, estimated: true },
      quota: { reason: 'Pi quota is unavailable.' },
      providerUsage: { family: 'codex', providerId: 'openai', state: 'ready' },
    });

    expect(parsed.providerUsage).toBeUndefined();
    expect(parsed.model.provider).toBe('openai');
  });
};

const familyPinTests = () => {
  test('pins each supported Pi provider to its family and never carries old Codex limits into an Anthropic selection', async () => {
    const usage = createProviderUsage({
      transport: async (request) => ({
        ...account(),
        credentialSource: 'unknown',
        label: FAMILY_LABELS[request.family],
      }),
    });

    let codex: ProviderUsageSnapshot | undefined;

    for (const provider of familyProviders) {
      const ready = await readPinned(usage, provider);

      if (provider === 'openai-codex') {
        codex = ready;
      }

      expectFamilyLabel(provider, ready);
    }

    if (!codex) {
      throw new Error('Missing Codex fixture.');
    }

    expectCodexOnlyForOpenAi(codex);
    await usage.close();
  });
};

const cachedErrorTests = () => {
  test('accepts fresh unavailable errors and failed accounts showing their cached limits', async () => {
    let now = 0;
    let failure = false;

    const usage = createProviderUsage({
      ttlMs: 60_000,
      now: () => now,
      transport: async () =>
        failure
          ? { ...account(), status: 'error', errorCode: 'USAGE_UNAVAILABLE', limits: [] }
          : account(),
    });

    usage.readSnapshot(selection);
    await settled(usage);
    failure = true;
    now = 60_000;

    const refreshing = usage.readSnapshot(selection);

    expect(isAgentStatus(agentRoundtrip(selection.provider, refreshing))).toBe(true);
    await settled(usage);

    const stale = usage.readSnapshot(selection);

    expect(stale).toMatchObject({
      state: 'ready',
      stale: true,
      account: { status: 'success', stale: true, limits: [{ percentage: 45 }] },
    });
    expect(isAgentStatus(agentRoundtrip(selection.provider, stale))).toBe(true);
    await usage.close();

    const unavailable = createProviderUsage({
      transport: async () => ({ ...account(), status: 'error', limits: [] }),
    });

    unavailable.readSnapshot(selection);
    await settled(unavailable);

    const fresh = unavailable.readSnapshot(selection);

    expect(fresh).toMatchObject({
      state: 'error',
      stale: false,
      account: { status: 'error', limits: [] },
    });
    expect(isAgentStatus(agentRoundtrip(selection.provider, fresh))).toBe(true);
    await unavailable.close();
  });

  test('says plainly that a login needs signing in again, rather than showing old limits as out of date', async () => {
    let now = 0;
    let signedOut = false;

    const usage = createProviderUsage({
      ttlMs: 60_000,
      now: () => now,
      transport: async () =>
        signedOut
          ? { ...account(), status: 'error', errorCode: 'SIGN_IN_REQUIRED', limits: [] }
          : account(),
    });

    usage.readSnapshot(selection);
    await settled(usage);
    signedOut = true;
    now = 60_000;
    usage.readSnapshot(selection);
    await settled(usage);

    const snapshot = usage.readSnapshot(selection);

    expect(snapshot).toMatchObject({
      state: 'error',
      stale: false,
      account: { status: 'error', stale: false, errorCode: 'SIGN_IN_REQUIRED', limits: [] },
    });
    expect(validSnapshot(snapshot)).toBe(true);
    await usage.close();
  });
};

describe('usage factory / API boundary roundtrip', () => {
  test('accepts legitimate missing-selection, missing-transport and unsupported-provider outputs without freezing chat', async () => {
    const usage = createProviderUsage({});

    for (const provider of ['openai', 'custom-openai', 'anthropic', 'openai-codex', '']) {
      const snapshot = usage.readSnapshot({ provider });

      expect(snapshot.state).toBe('unavailable');
      expect(snapshot.account).toBeNull();
      expect(validSnapshot(snapshot)).toBe(true);
      expect(isAgentStatus(agentRoundtrip(provider, snapshot))).toBe(true);

      if (provider === 'custom-openai') {
        expect(snapshot.family).toBeNull();
        expect(snapshot.reason).toBe('unsupported-provider');
      } else if (provider) {
        expect(snapshot.reason).toBe('adapter-not-configured');
      } else {
        expect(snapshot.reason).toBe('provider-not-selected');
      }
    }

    const noSelection = usage.readSnapshot();

    expect(isAgentStatus(agentRoundtrip('anthropic', noSelection))).toBe(true);
    await usage.close();
  });

  familyPinTests();
  cachedErrorTests();
});

test('Claude Code asks for its own family, apart from Pi’s Anthropic login', async () => {
  const families: string[] = [];

  const usage = createProviderUsage({
    transport: async (request) => {
      families.push(request.family);

      return request.family === 'claude-code'
        ? { ...account(), label: 'Claude Code', credentialSource: 'claude-code' }
        : { ...account(), label: 'Anthropic', credentialSource: 'pi-oauth' };
    },
  });

  usage.readSnapshot({ provider: 'anthropic' });
  usage.readSnapshot({ provider: 'claude-code' });
  await settled(usage, { provider: 'anthropic' });
  await settled(usage, { provider: 'claude-code' });

  const snapshot = (provider: string) => usage.readSnapshot({ provider });

  expect(families).toEqual(['anthropic', 'claude-code']);
  expect(snapshot('anthropic')).toMatchObject({ family: 'anthropic', state: 'ready' });
  expect(snapshot('anthropic').account?.credentialSource).toBe('pi-oauth');
  expect(snapshot('claude-code')).toMatchObject({ family: 'claude-code', state: 'ready' });
  expect(snapshot('claude-code').account?.credentialSource).toBe('claude-code');
});

test('a refresh asks the provider again, but not for every press', async () => {
  let time = 1_000_000;
  let reads = 0;

  const usage = createProviderUsage({
    now: () => time,
    transport: async () => {
      reads += 1;

      return { ...account(), label: 'Anthropic' };
    },
  });

  const read = async () => {
    usage.readSnapshot({ provider: 'anthropic' });
    await settled(usage, { provider: 'anthropic' });
  };

  await read();
  await read();
  expect(reads).toBe(1);

  usage.refresh();
  await read();
  expect(reads).toBe(1);

  time += 30_000;
  usage.refresh();
  await read();
  expect(reads).toBe(2);
  await usage.close();
});

test('forgetting a provider drops its readings, saved ones too, and its next read starts afresh', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-usage-forget-'));
  const cacheFile = join(dir, 'provider-usage.json');
  const copilot = { provider: 'github-copilot' };
  let organization: string | undefined;

  const usage = createProviderUsage({
    cacheFile,
    transport: async () => ({
      ...account(),
      label: 'GitHub Copilot',
      ...(organization ? { accountName: organization } : {}),
    }),
  });

  try {
    usage.readSnapshot(copilot);
    usage.readSnapshot(selection);
    await settled(usage, copilot);
    await settled(usage);
    expect(usage.readSnapshot(copilot).account?.accountName).toBeUndefined();

    organization = 'acme';
    usage.forget('github-copilot');

    expect(Object.keys(JSON.parse(await readFile(cacheFile, 'utf8')))).toEqual(['openai-codex']);
    expect(usage.readSnapshot(copilot)).toMatchObject({ state: 'loading', account: null });
    await settled(usage, copilot);
    expect(usage.readSnapshot(copilot).account?.accountName).toBe('acme');
  } finally {
    await usage.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('an account the app reads comes from the app, never through visor, and waits for its reader', async () => {
  const families: string[] = [];
  let visor = 0;

  const transport = async () => {
    visor++;

    return account();
  };

  const usage = createProviderUsage({
    transport,
    appReader: async (family) => {
      families.push(family);

      return { ...account(), label: PROVIDER_USAGE_LABELS[family] };
    },
  });

  usage.readSnapshot({ provider: 'antigravity' });
  await settled(usage, { provider: 'antigravity' });

  expect(usage.readSnapshot({ provider: 'antigravity' })).toMatchObject({
    state: 'ready',
    family: 'antigravity',
    account: { label: 'Antigravity' },
  });
  expect(families).toEqual(['antigravity']);
  expect(visor).toBe(0);
  await usage.close();

  const without = createProviderUsage({ transport });

  expect(without.readSnapshot({ provider: 'antigravity' })).toMatchObject({
    state: 'unavailable',
    reason: 'adapter-not-configured',
  });
  await without.close();
});
