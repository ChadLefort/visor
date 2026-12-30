import { homedir } from 'node:os';

import { runCapture } from '@visor/cli-shared/process/shell';
import {
  copilotCreditsPath,
  parseCopilotCredits,
  parseGithubLogin,
} from '@visor/shared/models/copilot-credits';
import {
  copilotBillingPath,
  usageAccountsPath,
  UsageAccountsSchema,
  usageShare,
} from '@visor/shared/models/provider-usage';
import type { ProviderUsageErrorReason } from '@visor/shared/models/provider-usage';
import { readOwnedJson } from '@visor/shared/profile/owned-json.node';
import { z } from 'zod';

import { resetAtOf } from '../formatting';
import type { UsageFetch, UsageRequestOptions } from '../request';
import { createProviderErrorResult, piUsageProvider } from '../results';
import type { ProviderResult } from '../types';

const provider = piUsageProvider('github-copilot');

// Each seat adds its plan's credits to the organization's pool every month, as GitHub bills them.
const CREDITS_PER_SEAT: Record<string, number> = { business: 1900, enterprise: 3900 };

const MAX_CHOICE_BYTES = 4096;

export const copilotOrganization = () => {
  try {
    const parsed = UsageAccountsSchema.safeParse(
      readOwnedJson(
        usageAccountsPath(process.env, homedir()),
        'Usage accounts are unavailable.',
        MAX_CHOICE_BYTES,
      ),
    );

    return parsed.success ? (parsed.data['github-copilot']?.organization ?? null) : null;
  } catch {
    return null;
  }
};

const SummarySchema = z.object({
  timePeriod: z.object({ year: z.int(), month: z.int().min(1).max(12) }),
  usageItems: z.array(
    z.object({ sku: z.string(), grossQuantity: z.number(), netAmount: z.number() }),
  ),
});

const SeatsSchema = z.object({
  plan_type: z.string().optional(),
  seat_breakdown: z.object({ total: z.int().nonnegative() }),
});

// An organization's billing is read with the owner's GitHub CLI login; Pi's Copilot sign-in can't.
const readGhToken = async (signal: AbortSignal) => {
  const result = await runCapture('gh', ['auth', 'token', '--hostname', 'github.com'], {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });

  const token = result.exitCode === 0 && result.stdout.trim();

  if (token) return token;

  // gh says so when it has no login; anything else, like no gh or a slow one, may pass.
  if (/no oauth token|gh auth login|not logged in/i.test(result.stderr)) return null;

  throw new Error('The GitHub CLI could not be run.');
};

type CopilotOrganizationOptions = Pick<UsageRequestOptions, 'fetch'> & {
  signal: AbortSignal;
};

const failed = (
  message: string,
  extra: { signInRequired?: boolean; errorReason?: ProviderUsageErrorReason } = {},
): ProviderResult => ({ ...createProviderErrorResult(provider, message), ...extra });

const readFailure = (organization: string, status: number) => {
  if (status === 401) {
    return failed('Sign in to the GitHub CLI again with gh auth login.', { signInRequired: true });
  }

  if (status === 429) {
    return failed('GitHub is limiting reads for now.', { errorReason: 'rate-limited' });
  }

  if (status === 403 || status === 404) {
    return failed(
      `Your GitHub CLI login can't read ${organization}'s billing. Sign in as an owner or billing manager.`,
      { errorReason: 'provider-error' },
    );
  }

  return failed('GitHub answered with an error.', { errorReason: 'provider-error' });
};

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * The organization's included credits as used against its pool, and its paid usage beyond them.
 * The pool isn't in GitHub's API: it's each seat's monthly credits for its plan, so a plan this
 * doesn't know reports what's used with no limit.
 */
const copilotOrganizationResult = (
  organization: string,
  summary: z.infer<typeof SummarySchema>,
  seats: z.infer<typeof SeatsSchema> | null,
  own: number | null,
): ProviderResult => {
  const credits = summary.usageItems.filter((item) => item.sku === 'copilot_ai_unit');
  const used = credits.reduce((total, item) => total + item.grossQuantity, 0);
  const spent = credits.reduce((total, item) => total + item.netAmount, 0);
  const perSeat = seats?.plan_type ? CREDITS_PER_SEAT[seats.plan_type] : undefined;
  const limit = perSeat && seats?.seat_breakdown.total ? perSeat * seats.seat_breakdown.total : 0;
  // The pool resets at midnight UTC on the first of each month.
  const reset = Date.UTC(summary.timePeriod.year, summary.timePeriod.month, 1);

  return {
    id: provider.id,
    family: provider.family,
    name: provider.name,
    status: 'success',
    accountName: organization,
    limits: [
      {
        label: 'Included credits',
        kind: 'credits',
        percentage: limit ? usageShare((used / limit) * 100) : null,
        resetAt: resetAtOf(reset),
        amount: { used: Math.round(used), ...(limit ? { limit } : {}), unit: 'count' },
      },
    ],
    readings: [
      ...(own === null
        ? []
        : [{ label: 'Your credits', value: cents(own), unit: 'count' as const }]),
      { label: 'Additional usage', value: cents(spent), unit: 'usd' },
    ],
  };
};

const githubGet = (fetcher: UsageFetch, token: string, path: string, signal: AbortSignal) =>
  fetcher(`https://api.github.com/${path}`, {
    signal,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'visor-ai-usage',
      'X-GitHub-Api-Version': '2026-03-10',
    },
  });

const readSeats = async (response: Response) => {
  if (!response.ok) return null;

  const parsed = SeatsSchema.safeParse(await response.json());

  return parsed.success ? parsed.data : null;
};

const OWN_CREDITS_MS = 5000;

const readOwnCredits = async (
  organization: string,
  get: (path: string, signal: AbortSignal) => Promise<Response>,
  signal: AbortSignal,
) => {
  const soon = AbortSignal.any([signal, AbortSignal.timeout(OWN_CREDITS_MS)]);

  const read = async (path: string): Promise<unknown> => {
    const response = await get(path, soon);

    return response.ok ? response.json() : null;
  };

  try {
    const login = parseGithubLogin(await read('user'));

    if (!login) return null;

    const month = new Date().toISOString().slice(0, 7);

    const used = parseCopilotCredits(
      await read(copilotCreditsPath(organization, login, month)),
      login,
    );

    return used && used.reduce((total, { credits }) => total + credits, 0);
  } catch {
    return null;
  }
};

export const readCopilotOrganizationUsage = async (
  organization: string,
  { signal, fetch: fetcher = fetch }: CopilotOrganizationOptions,
): Promise<ProviderResult> => {
  const login = await readGhToken(signal).catch((error: unknown) => {
    signal.throwIfAborted();

    return error instanceof Error ? error : new Error('The GitHub CLI could not be run.');
  });

  if (login instanceof Error) {
    return failed('The GitHub CLI could not be run.', { errorReason: 'provider-error' });
  }

  if (!login) {
    return failed('Sign in to the GitHub CLI with gh auth login to read organization usage.', {
      signInRequired: true,
    });
  }

  const org = encodeURIComponent(organization);
  const get = (path: string, until: AbortSignal) => githubGet(fetcher, login, path, until);

  try {
    const [summary, seats, own] = await Promise.all([
      get(copilotBillingPath(organization), signal),
      get(`orgs/${org}/copilot/billing`, signal),
      readOwnCredits(organization, get, signal),
    ]);

    if (!summary.ok) return readFailure(organization, summary.status);

    const parsed = SummarySchema.safeParse(await summary.json());

    if (!parsed.success) {
      return failed('Usage data unavailable.', { errorReason: 'provider-error' });
    }

    return copilotOrganizationResult(organization, parsed.data, await readSeats(seats), own);
  } catch {
    signal.throwIfAborted();

    return failed('GitHub could not be reached.', { errorReason: 'network' });
  }
};
