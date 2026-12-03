import type { AiUsageConfig } from '@visor/cli-shared/features/ai-usage/config';
import type { ProviderFamily, ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import { isOwnUsageFamily, OWN_USAGE_FAMILIES } from '@visor/shared/models/provider-usage';
import type { CliUsageFamily, PiUsageFamily } from '@visor/shared/models/provider-usage';

import { claudeCodeLoginAvailable } from './auth/anthropic';
import { usageHost } from './pi-usage/host';
import type { UsageHost } from './pi-usage/host';
import {
  fetchConfiguredAnthropicUsage,
  fetchConfiguredClaudeCodeUsage,
  fetchReadOnlyAnthropicUsage,
  fetchReadOnlyClaudeCodeUsage,
} from './providers/anthropic';
import {
  copilotOrganization,
  readCopilotOrganizationUsage,
} from './providers/copilot-organization';
import type { UsageRequestOptions } from './request';
import { createNotConfiguredResult, piUsageProvider, STATIC_USAGE_PROVIDERS } from './results';

export type AiUsageProviderDefinition = {
  id: string;
  family: ProviderFamily;
  name: string;
  fetch: () => Promise<ProviderResult>;
};

type UsageReader = {
  load: (options: UsageRequestOptions) => Promise<ProviderResult>;
  /**
   * How JSON mode reads it. Pi refreshes and saves its own sign-ins, and Claude Code's file login
   * is refreshed and written back the way Claude Code would, as the usage protocol describes; the
   * macOS Keychain is only ever read. Null when the account has no sign-in.
   */
  read: (options: UsageRequestOptions & { signal: AbortSignal }) => Promise<ProviderResult | null>;
};

type OwnFamily = keyof AiUsageConfig;

type OwnReader = UsageReader & {
  available?: () => boolean;
};

const OWN_READERS: Record<OwnFamily, OwnReader> = {
  anthropic: { load: fetchConfiguredAnthropicUsage, read: fetchReadOnlyAnthropicUsage },
  'claude-code': {
    load: fetchConfiguredClaudeCodeUsage,
    read: fetchReadOnlyClaudeCodeUsage,
    available: claudeCodeLoginAvailable,
  },
};

const readPiUsage = async (
  family: PiUsageFamily,
  options: UsageRequestOptions,
  signal: AbortSignal,
) => (await (options.host ?? usageHost)()).query(family, signal);

const piUsageReader = (family: PiUsageFamily): UsageReader => ({
  load: async (options) =>
    (await readPiUsage(family, options, AbortSignal.timeout(20_000))) ??
    createNotConfiguredResult(piUsageProvider(family)),
  read: (options) => readPiUsage(family, options, options.signal),
});

// Copilot's own seat through pi-usage, or the organization pool the owner chose in Visor, which
// only the GitHub CLI's login can read.
const copilotReader = (): UsageReader => {
  const own = piUsageReader('github-copilot');

  return {
    load: (options) => {
      const organization = copilotOrganization();

      return organization
        ? readCopilotOrganizationUsage(organization, {
            ...options,
            signal: AbortSignal.timeout(20_000),
          })
        : own.load(options);
    },
    read: (options) => {
      const organization = copilotOrganization();

      if (!organization) return own.read(options);

      options.onSource?.('github-cli');

      return readCopilotOrganizationUsage(organization, options);
    },
  };
};

export const USAGE_READERS: Record<CliUsageFamily, UsageReader> = {
  ...OWN_READERS,
  'openai-codex': piUsageReader('openai-codex'),
  openai: piUsageReader('openai'),
  'github-copilot': copilotReader(),
  openrouter: piUsageReader('openrouter'),
  fireworks: piUsageReader('fireworks'),
  'vercel-ai-gateway': piUsageReader('vercel-ai-gateway'),
  'opencode-go': piUsageReader('opencode-go'),
  xai: piUsageReader('xai'),
};

export const switchedOff = (family: CliUsageFamily, toggles?: AiUsageConfig) =>
  isOwnUsageFamily(family) && toggles?.[family] === false;

export const signedInPiUsageFamilies = async (host: () => Promise<UsageHost> = usageHost) =>
  (await host()).signedIn();

export const getAiUsageProviders = (
  toggles: AiUsageConfig,
  piFamilies: readonly PiUsageFamily[],
  options: UsageRequestOptions = {},
): AiUsageProviderDefinition[] => [
  ...OWN_USAGE_FAMILIES.flatMap((family) => {
    const { load, available } = OWN_READERS[family];

    if (!toggles[family] || (available && !available())) return [];

    return [{ ...STATIC_USAGE_PROVIDERS[family], fetch: () => load(options) }];
  }),
  ...piFamilies.map((family) => ({
    ...piUsageProvider(family),
    fetch: () => USAGE_READERS[family].load(options),
  })),
];
