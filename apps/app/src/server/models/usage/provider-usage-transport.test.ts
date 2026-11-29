import { afterEach, describe, expect, test } from 'bun:test';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PROVIDER_USAGE_PROTOCOL_VERSION } from '@visor/shared/models/provider-usage';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';

import { OutdatedCliError, parseProviderUsageResponse } from './provider-usage-protocol';
import { createProviderUsageTransport } from './provider-usage-transport';

const directories: string[] = [];

afterEach(async () => {
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true });
});

const fixture = async (source: string) => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-usage-'));

  directories.push(dir);

  const executable = join(dir, 'visor');

  await writeFile(executable, `#!${process.execPath} --no-env-file\n${source}\n`);
  await chmod(executable, 0o700);

  return executable;
};

const request = {
  protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
  family: 'openai-codex',
} as const;

const account = {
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
      percentage: 15,
      percentageMeaning: 'used',
      resetLabel: '01-02 3:00 PM',
      resetAt: null,
    },
  ],
} satisfies ProviderUsageAccount;

const response = {
  protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
  ok: true,
  family: 'openai-codex',
  account,
};

const signal = () => AbortSignal.timeout(5000);

const cancellationTests = () => {
  test('bounds process time and cancels only its owned child, including ignored SIGTERM', async () => {
    const executable = await fixture(
      `process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);`,
    );

    const start = Date.now();

    await expect(
      createProviderUsageTransport(executable, { timeoutMs: 100, terminateGraceMs: 20 })(
        request,
        signal(),
      ),
    ).rejects.toThrow('Usage is unavailable.');
    expect(Date.now() - start).toBeLessThan(2000);
  });

  test('supports caller cancellation and rejects an already-cancelled request without a spawn', async () => {
    const controller = new AbortController();

    controller.abort();
    await expect(
      createProviderUsageTransport('/must-not-spawn')(request, controller.signal),
    ).rejects.toThrow();

    const executable = await fixture(`setInterval(() => {}, 1000);`);
    const cancel = new AbortController();

    const pending = createProviderUsageTransport(executable, { terminateGraceMs: 20 })(
      request,
      cancel.signal,
    );

    cancel.abort();
    await expect(pending).rejects.toThrow('Usage is unavailable.');
  });

  test('reports a missing executable with a sanitized error', async () => {
    await expect(
      createProviderUsageTransport('/private/secret-not-a-command')(request, signal()),
    ).rejects.toThrow('Usage is unavailable.');
  });
};

const invalidResponses = [
  { ...response, protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION - 1 },
  { protocolVersion: 1, ok: true, family: 'openai-codex', accounts: [account] },
  { ...response, account: { ...account, label: 'person@example.com' } },
  { ...response, account: { ...account, cacheAgeMs: -1 } },
  {
    ...response,
    account: {
      ...account,
      limits: [
        {
          label: 'foo',
          kind: 'window',
          percentage: '0',
          percentageMeaning: 'used',
          resetLabel: null,
          resetAt: null,
        },
      ],
    },
  },
];

const dtoTests = () => {
  test('accepts the gh login that reads Copilot billing', () => {
    const value = {
      ...response,
      family: 'github-copilot',
      account: { ...account, label: 'GitHub Copilot', credentialSource: 'pi' },
    };

    expect(
      parseProviderUsageResponse(JSON.stringify(value), {
        protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
        family: 'github-copilot',
      })?.credentialSource,
    ).toBe('pi');
  });

  test("accepts Claude Code's login as its own family", () => {
    const value = {
      ...response,
      family: 'claude-code',
      account: { ...account, label: 'Claude Code', credentialSource: 'claude-code' },
    };

    expect(
      parseProviderUsageResponse(JSON.stringify(value), {
        protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
        family: 'claude-code',
      })?.credentialSource,
    ).toBe('claude-code');
  });

  test('accepts a family without an account', () => {
    expect(
      parseProviderUsageResponse(JSON.stringify({ ...response, account: null }), request),
    ).toBeNull();
  });

  test.each(invalidResponses)('rejects invalid DTO metadata %j', (value) => {
    expect(() => parseProviderUsageResponse(JSON.stringify(value), request)).toThrow();
  });

  test('drops unknown fields rather than leaking raw provider errors or credentials', () => {
    const value = {
      ...response,
      token: 'secret',
      account: { ...account, errorMessage: 'secret', accessToken: 'secret' },
    };

    expect(
      JSON.stringify(parseProviderUsageResponse(JSON.stringify(value), request)),
    ).not.toContain('secret');
  });
};

const outdatedTests = () => {
  // A visor from before this protocol turns the request down, exit 1, as visor does.
  const older = () =>
    fixture(
      `process.stdout.write(${JSON.stringify(JSON.stringify({ protocolVersion: 2, ok: false, error: { code: 'INVALID_REQUEST', message: 'Invalid usage JSON request.' } }))}); process.exit(1);`,
    );

  const current = () =>
    fixture(
      `await Bun.stdin.text(); process.stdout.write(${JSON.stringify(JSON.stringify(response))});`,
    );

  test("reads usage through the app's own visor when the one named is too old, saying so once", async () => {
    const named = await older();
    const app = await current();
    const told: [string, string | undefined][] = [];

    const transport = createProviderUsageTransport(named, {
      fallback: () => app,
      outdated: (executable, fallback) => told.push([executable, fallback]),
    });

    expect(await transport(request, signal())).toEqual(account);
    expect(await transport(request, signal())).toEqual(account);
    expect(told).toEqual([[named, app]]);
  });

  test('names the visor that is too old when there is no other to read usage with', async () => {
    const named = await older();

    await expect(createProviderUsageTransport(named)(request, signal())).rejects.toBeInstanceOf(
      OutdatedCliError,
    );
  });
};

describe('read-only pid process transport', () => {
  test('uses only the documented flag and one selected-family request, with no credentials', async () => {
    const executable = await fixture(`
      if (JSON.stringify(process.argv.slice(2)) !== '["--ai-usage-json"]') process.exit(2);
      const request = await Bun.stdin.text();
      if (request !== ${JSON.stringify(`${JSON.stringify(request)}\n`)}) process.exit(3);
      process.stdout.write(${JSON.stringify(JSON.stringify(response))});
    `);

    expect(await createProviderUsageTransport(executable)(request, signal())).toEqual(account);
  });

  test('finds visor on each read, so one fixed after startup answers the next', async () => {
    const executable = await fixture(
      `await Bun.stdin.text(); process.stdout.write(${JSON.stringify(JSON.stringify(response))});`,
    );

    let usable = false;

    const transport = createProviderUsageTransport(() => {
      if (!usable) throw new Error('VISOR_CLI_PATH names /private/secret, which does not exist.');

      return executable;
    });

    await expect(transport(request, signal())).rejects.toThrow('Usage is unavailable.');
    usable = true;
    expect(await transport(request, signal())).toEqual(account);
  });

  test.each([
    `process.stdout.write('Interactive TUI');`,
    `process.stdout.write(${JSON.stringify(`${JSON.stringify(response)}\n${JSON.stringify(response)}`)});`,
    `process.stdout.write(${JSON.stringify(JSON.stringify({ ...response, family: 'anthropic' }))});`,
    `process.stderr.write('secret-access /private/auth.json person@example.com'); process.exit(1);`,
    `process.stdout.write('x'.repeat(65537));`,
    `process.stderr.write('x'.repeat(8193));`,
  ])('rejects invalid, oversized or failed responses without exposing stderr', async (source) => {
    const executable = await fixture(source);

    await expect(createProviderUsageTransport(executable)(request, signal())).rejects.toThrow(
      'Usage is unavailable.',
    );
  });

  cancellationTests();
  outdatedTests();
});

describe('usage response boundary', () => {
  test('preserves null percentages, human resets and values above 100 without aggregation', () => {
    const value = {
      ...response,
      account: {
        ...account,
        limits: [
          { ...account.limits[0], percentage: null },
          {
            label: 'Weekly limit',
            kind: 'window',
            percentage: 132,
            percentageMeaning: 'used',
            resetLabel: '01-03 3:00 PM',
            resetAt: null,
          },
        ],
      },
    };

    const parsed = parseProviderUsageResponse(JSON.stringify(value), request);

    expect(parsed?.limits.map((item) => item.percentage)).toEqual([null, 132]);
    expect(parsed?.limits[0]?.resetAt).toBeNull();
  });

  test("accepts Anthropic's extra usage next to its time windows", () => {
    const value = {
      ...response,
      account: {
        ...account,
        limits: [
          ...account.limits,
          {
            label: 'Extra usage',
            kind: 'extra',
            percentage: 49.4,
            percentageMeaning: 'used',
            resetLabel: null,
            resetAt: null,
          },
        ],
      },
    };

    expect(
      parseProviderUsageResponse(JSON.stringify(value), request)?.limits.map(
        (limit) => limit.label,
      ),
    ).toEqual(['5-hour limit', 'Extra usage']);
  });

  dtoTests();
});

test('carries banked resets and rejects malformed ones', () => {
  const value = (banked: unknown) =>
    JSON.stringify({ ...response, account: { ...account, banked } });

  expect(
    parseProviderUsageResponse(value({ count: 2, expiresLabel: '11-14 3:05 PM' }), request)?.banked,
  ).toEqual({ count: 2, expiresLabel: '11-14 3:05 PM' });
  expect(() =>
    parseProviderUsageResponse(value({ count: 0, expiresLabel: null }), request),
  ).toThrow();
  expect(() =>
    parseProviderUsageResponse(value({ count: 1, expiresLabel: 'soon' }), request),
  ).toThrow();
});
