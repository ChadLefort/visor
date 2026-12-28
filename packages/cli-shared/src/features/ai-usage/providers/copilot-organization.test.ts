import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ExecResult } from '@visor/cli-shared/process/shell';
import { copilotCreditsPath } from '@visor/shared/models/copilot-credits';
import { PROVIDER_USAGE_PROTOCOL_VERSION } from '@visor/shared/models/provider-usage';

import type { UsageFetch } from '../request';

const signedIn = (token: string | null): ExecResult =>
  token
    ? { exitCode: 0, stdout: `${token}\n`, stderr: '' }
    : {
        exitCode: 1,
        stdout: '',
        stderr: 'You are not logged into any GitHub hosts. To log in, run: gh auth login',
      };

// oxlint-disable-next-line visor/comments -- the real gh reads the owner's login
// What `gh auth token` answers. The real gh would read the owner's login.
let gh = async () => signedIn('fake-gh-token');

const shell = await import('@visor/cli-shared/process/shell');

await mock.module('@visor/cli-shared/process/shell', () => ({
  ...shell,
  runCapture: async (command: string) => {
    if (command !== 'gh') throw new Error(`Unexpected ${command}`);

    return gh();
  },
}));

const { queryUsageJson } = await import('../json');

const { copilotOrganization, readCopilotOrganizationUsage } =
  await import('./copilot-organization');

const SUMMARY =
  'https://api.github.com/organizations/acme/settings/billing/usage/summary?product=Copilot';

const SEATS = 'https://api.github.com/orgs/acme/copilot/billing';

const summary = {
  timePeriod: { year: 2026, month: 11 },
  organization: 'acme',
  product: 'Copilot',
  usageItems: [
    { sku: 'copilot_ai_unit', grossQuantity: 6533.25, netAmount: 1.239, unitType: 'ai-units' },
    { sku: 'copilot_for_business', grossQuantity: 2.67, netAmount: 50.67, unitType: 'user-months' },
  ],
};

const seats = { plan_type: 'business', seat_breakdown: { total: 4, active_this_cycle: 3 } };

const USER = 'https://api.github.com/user';

const OWN = `https://api.github.com/${copilotCreditsPath('acme', 'chell', new Date().toISOString().slice(0, 7))}`;

const credits = (user: string) => ({
  user,
  usageItems: [
    { model: 'GPT-6 Luna', grossQuantity: 40.254, grossAmount: 0.4, netAmount: 0 },
    { model: 'Claude Haiku 5.5', grossQuantity: 22.5, grossAmount: 0.23, netAmount: 0 },
  ],
});

const own = {
  [USER]: () => Response.json({ login: 'chell' }),
  [OWN]: () => Response.json(credits('Chell')),
};

type Answers = Record<string, () => Response>;

const github = (answers: Answers) => {
  const requests: { url: string; authorization: string | null; version: string | null }[] = [];

  const fetcher: UsageFetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);

    requests.push({
      url,
      authorization: headers.get('Authorization'),
      version: headers.get('X-GitHub-Api-Version'),
    });

    const answer = answers[url];

    if (!answer) throw new Error(`Unexpected request to ${url}`);

    return answer();
  };

  return { fetcher, requests };
};

const read = (answers: Answers, token: string | null = 'fake-gh-token') => {
  const { fetcher, requests } = github(answers);

  gh = async () => signedIn(token);

  return {
    requests,
    result: readCopilotOrganizationUsage('acme', {
      signal: AbortSignal.timeout(5000),
      fetch: fetcher,
    }),
  };
};

describe('readCopilotOrganizationUsage', () => {
  it('reads the pool as each seat’s credits, used against it, with the spend beyond it apart', async () => {
    const { result, requests } = read({
      ...own,
      [SUMMARY]: () => Response.json(summary),
      [SEATS]: () => Response.json(seats),
    });

    expect(await result).toEqual({
      id: 'github-copilot',
      family: 'github-copilot',
      name: 'GitHub Copilot',
      status: 'success',
      accountName: 'acme',
      limits: [
        {
          label: 'Included credits',
          kind: 'credits',
          percentage: 86,
          resetLabel: expect.stringMatching(/^\d{2}-\d{2} \d{1,2}:\d{2} [AP]M$/),
          resetAt: new Date(Date.UTC(2026, 11, 1)).toISOString(),
          amount: { used: 6533, limit: 7600, unit: 'count' },
        },
      ],
      readings: [
        { label: 'Your credits', value: 62.75, unit: 'count' },
        { label: 'Additional usage', value: 1.24, unit: 'usd' },
      ],
    });
    expect(requests).toEqual(
      [SUMMARY, SEATS, USER, OWN].map((url) => ({
        url,
        authorization: 'Bearer fake-gh-token',
        version: '2026-03-10',
      })),
    );
  });

  it.each([
    ['answers for somebody else', { ...own, [OWN]: () => Response.json(credits('wheatley')) }],
    ['refuses the read', { ...own, [OWN]: () => new Response('{}', { status: 403 }) }],
    ['doesn’t say who is signed in', { [USER]: () => new Response('{}', { status: 500 }) }],
  ])('leaves out only the owner’s line when GitHub %s', async (_case, answers) => {
    const { result } = read({
      ...answers,
      [SUMMARY]: () => Response.json(summary),
      [SEATS]: () => Response.json(seats),
    });

    expect(await result).toMatchObject({
      status: 'success',
      readings: [{ label: 'Additional usage', value: 1.24, unit: 'usd' }],
    });
  });

  it('counts Enterprise seats at their own credits, and resets in January after December', async () => {
    const { result } = read({
      [SUMMARY]: () => Response.json({ ...summary, timePeriod: { year: 2026, month: 12 } }),
      [SEATS]: () => Response.json({ plan_type: 'enterprise', seat_breakdown: { total: 2 } }),
    });

    const [limit] = (await result).limits;

    expect(limit?.amount).toEqual({ used: 6533, limit: 7800, unit: 'count' });
    expect(limit?.resetAt).toBe(new Date(Date.UTC(2027, 0, 1)).toISOString());
  });

  it.each([
    [
      'a plan it doesn’t know',
      () => Response.json({ plan_type: 'pro', seat_breakdown: { total: 4 } }),
    ],
    ['no seat details for this login', () => new Response('{}', { status: 403 })],
  ])('reports what’s used with no limit for %s', async (_case, answer) => {
    const { result } = read({ [SUMMARY]: () => Response.json(summary), [SEATS]: answer });
    const [limit] = (await result).limits;

    expect(limit?.percentage).toBeNull();
    expect(limit?.amount).toEqual({ used: 6533, unit: 'count' });
  });

  it('counts an organization with no credits used yet as nothing used', async () => {
    const { result } = read({
      [SUMMARY]: () => Response.json({ ...summary, usageItems: [] }),
      [SEATS]: () => Response.json(seats),
    });

    expect((await result).limits[0]).toMatchObject({
      percentage: 0,
      amount: { used: 0, limit: 7600 },
    });
  });

  it('asks for a GitHub CLI sign-in without reading anything when there is none', async () => {
    const { result, requests } = read({}, null);

    expect(await result).toMatchObject({ status: 'error', signInRequired: true });
    expect(requests).toEqual([]);
  });

  it('keeps a GitHub CLI that couldn’t run apart from a missing login, so the last reading stays', async () => {
    gh = async () => ({ exitCode: 1, stdout: '', stderr: 'spawn gh ENOENT' });

    const result = await readCopilotOrganizationUsage('acme', {
      signal: AbortSignal.timeout(5000),
      fetch: github({}).fetcher,
    });

    expect(result).toMatchObject({ status: 'error', errorReason: 'provider-error' });
    expect(result.signInRequired).toBeUndefined();
  });

  it.each([
    [401, { signInRequired: true }],
    [
      403,
      {
        errorReason: 'provider-error',
        errorMessage: expect.stringContaining('owner or billing manager'),
      },
    ],
    [
      404,
      {
        errorReason: 'provider-error',
        errorMessage: expect.stringContaining("can't read acme's billing"),
      },
    ],
    [429, { errorReason: 'rate-limited' }],
    [500, { errorReason: 'provider-error' }],
  ])('turns a %i from GitHub into an error the owner can act on', async (status, expected) => {
    const { result } = read({
      [SUMMARY]: () => new Response('{"message":"no"}', { status }),
      [SEATS]: () => Response.json(seats),
    });

    expect(await result).toMatchObject({ status: 'error', limits: [], ...expected });
  });

  it('turns a malformed answer or an unreachable GitHub into a failure a later read may get past', async () => {
    const malformed = read({
      [SUMMARY]: () => Response.json({ usageItems: 'nope' }),
      [SEATS]: () => Response.json(seats),
    });

    const offline = read({
      [SUMMARY]: () => {
        throw new TypeError('fetch failed');
      },
      [SEATS]: () => Response.json(seats),
    });

    expect(await malformed.result).toMatchObject({
      status: 'error',
      errorReason: 'provider-error',
    });
    expect(await offline.result).toMatchObject({ status: 'error', errorReason: 'network' });
  });
});

describe('the chosen Copilot pool', () => {
  const originalConfigHome = process.env.XDG_CONFIG_HOME;
  let home: string;
  let file: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'visor-copilot-org-'));
    file = join(home, 'visor', 'usage-accounts.json');
    mkdirSync(join(home, 'visor'));
    process.env.XDG_CONFIG_HOME = home;
  });

  afterEach(() => {
    if (originalConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = originalConfigHome;

    rmSync(home, { recursive: true, force: true });
  });

  it('is the owner’s own seat unless the shared file names an organization it can read', () => {
    expect(copilotOrganization()).toBeNull();

    writeFileSync(file, JSON.stringify({ 'github-copilot': { organization: 'acme' }, later: 1 }));
    expect(copilotOrganization()).toBe('acme');

    for (const broken of [
      '{',
      '[]',
      JSON.stringify({ 'github-copilot': { organization: '../x' } }),
    ]) {
      writeFileSync(file, broken);
      expect(copilotOrganization()).toBeNull();
    }

    const target = join(home, 'elsewhere.json');

    writeFileSync(target, JSON.stringify({ 'github-copilot': { organization: 'acme' } }));
    rmSync(file);
    symlinkSync(target, file);
    expect(copilotOrganization()).toBeNull();

    rmSync(file);
    mkdirSync(file);
    expect(copilotOrganization()).toBeNull();
  });

  it('answers JSON mode from the organization’s pool, with its name and no credential named', async () => {
    writeFileSync(file, JSON.stringify({ 'github-copilot': { organization: 'acme' } }));
    gh = async () => signedIn('fake-gh-token');

    const { fetcher } = github({
      [SUMMARY]: () => Response.json(summary),
      [SEATS]: () => Response.json(seats),
    });

    const response = await queryUsageJson(
      { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family: 'github-copilot' },
      {
        signal: AbortSignal.timeout(5000),
        fetch: fetcher,
      },
    );

    expect(response).toMatchObject({
      ok: true,
      family: 'github-copilot',
      account: {
        label: 'GitHub Copilot',
        accountName: 'acme',
        credentialSource: 'github-cli',
        status: 'success',
        limits: [
          {
            label: 'Included credits',
            percentage: 86,
            resetAt: new Date(Date.UTC(2026, 11, 1)).toISOString(),
            amount: { used: 6533, limit: 7600, unit: 'count' },
          },
        ],
        readings: [{ label: 'Additional usage', value: 1.24, unit: 'usd' }],
      },
    });
  });
});
