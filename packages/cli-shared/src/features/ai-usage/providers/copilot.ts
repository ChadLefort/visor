import { runCapture } from '../../../utils/shell';
import type { CopilotCredits } from '../config';
import { formatResetDate, getNextMonthStart } from '../formatting';
import type { UsageRequestOptions } from '../request';
import {
  createHttpErrorResult,
  createNotConfiguredResult,
  createProviderErrorResult,
  STATIC_USAGE_PROVIDERS,
} from '../results';
import type { ProviderResult } from '../types';

const copilotProvider = STATIC_USAGE_PROVIDERS['github-copilot'];

type CopilotAiCreditUsageResponse = {
  usageItems?: Array<{
    grossQuantity?: number;
    netQuantity?: number;
  }>;
};

const sumGrossCredits = (data: CopilotAiCreditUsageResponse): number =>
  (data.usageItems ?? []).reduce(
    (total, item) => total + (item.grossQuantity ?? item.netQuantity ?? 0),
    0,
  );

export const fetchCopilotUsage = async (
  token: string,
  { org, limit }: CopilotCredits,
  options: UsageRequestOptions = {},
): Promise<ProviderResult> => {
  try {
    const res = await (options.fetch ?? fetch)(
      `https://api.github.com/organizations/${encodeURIComponent(org)}/settings/billing/ai_credit/usage`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'visor-ai-usage',
          'X-GitHub-Api-Version': '2026-03-10',
        },
      },
    );

    if (!res.ok) return createHttpErrorResult(copilotProvider, res);

    const data = (await res.json()) as CopilotAiCreditUsageResponse;

    if (
      !Array.isArray(data.usageItems) ||
      data.usageItems.some(
        (item) => !item || !Number.isFinite(item.grossQuantity ?? item.netQuantity),
      )
    ) {
      return createProviderErrorResult(copilotProvider, 'Usage data unavailable');
    }

    const usedCredits = sumGrossCredits(data);
    const percentage = Math.min(100, Math.max(0, (usedCredits / limit) * 100));

    return {
      id: copilotProvider.id,
      family: copilotProvider.family,
      name: copilotProvider.name,
      status: 'success',
      detail: `${Math.round(usedCredits).toLocaleString()} / ${limit.toLocaleString()}`,
      limits: [
        {
          label: `${org} included AI credits`,
          percentage: Math.round(percentage * 10) / 10,
          resetAt: formatResetDate(getNextMonthStart()),
        },
      ],
    };
  } catch (error) {
    return createProviderErrorResult(
      copilotProvider,
      error instanceof Error ? error.message : 'Unknown error',
    );
  }
};

// An unavailable gh sign-in cannot supply a Copilot credential.
const readGhToken = async () => {
  const result = await runCapture('gh', ['auth', 'token', '--hostname', 'github.com'], {
    signal: AbortSignal.timeout(5000),
  });

  return (result.exitCode === 0 && result.stdout.trim()) || null;
};

export const fetchConfiguredCopilotUsage = async (
  options: UsageRequestOptions = {},
): Promise<ProviderResult> => {
  const credits = options.copilotCredits;

  if (!credits) return createNotConfiguredResult(copilotProvider);

  // The billing API takes a GitHub login. Pi's Copilot token only works against Copilot itself.
  const token = await readGhToken();

  if (token) options.onSource?.('gh-cli');

  if (!token) return createNotConfiguredResult(copilotProvider);

  return fetchCopilotUsage(token, credits, options);
};
