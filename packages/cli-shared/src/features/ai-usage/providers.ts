import type { ProviderFamily, ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import type { AiUsageConfig } from '@visor/cli-shared/types/common';
import {
  isOwnUsageFamily,
  OWN_USAGE_FAMILIES,
  PI_USAGE_FAMILIES,
  type PiUsageFamily,
  type ProviderUsageFamily,
} from '@visor/shared/models/provider-usage';

import { claudeCodeLoginAvailable } from './auth/anthropic';
import { type UsageHost, usageHost } from './pi-usage/host';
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
  /** How the TUI loads it. */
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
  /** Whether the TUI lists it at all on this machine. */
  available?: () => boolean;
};

// The accounts visor reads itself, each with its switch in config.json. Each Anthropic login is its
// own family: Pi's under Anthropic, and Claude Code's under its own.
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

const piReader = (family: PiUsageFamily) =>
  family === 'github-copilot' ? copilotReader() : piUsageReader(family);

/** Each account family visor reads, in the order the TUI lists them. */
export const USAGE_READERS: Record<ProviderUsageFamily, UsageReader> = {
  ...OWN_READERS,
  ...(Object.fromEntries(PI_USAGE_FAMILIES.map((family) => [family, piReader(family)])) as Record<
    PiUsageFamily,
    UsageReader
  >),
};

/** Whether config.json switches off one of the accounts visor reads itself. */
export const switchedOff = (family: ProviderUsageFamily, toggles?: AiUsageConfig) =>
  isOwnUsageFamily(family) && toggles?.[family] === false;

/** The pi-usage providers with a credential in Pi, which the TUI lists beside visor's own. */
export const signedInPiUsageFamilies = async (host: () => Promise<UsageHost> = usageHost) =>
  (await host()).signedIn();

/** The accounts the TUI shows: visor's own unless switched off, then Pi's signed-in providers. */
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
