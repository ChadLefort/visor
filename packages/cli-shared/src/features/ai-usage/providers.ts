import { STATIC_USAGE_PROVIDERS } from '@visor/cli-shared/features/ai-usage/results';
import type { ProviderFamily, ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import type { AiUsageConfig } from '@visor/cli-shared/types/common';
import type { ProviderUsageFamily } from '@visor/shared/models/provider-usage';

import { claudeCodeLoginAvailable } from './auth/anthropic';
import {
  fetchConfiguredAnthropicUsage,
  fetchConfiguredClaudeCodeUsage,
  fetchReadOnlyAnthropicUsage,
  fetchReadOnlyClaudeCodeUsage,
} from './providers/anthropic';
import { fetchConfiguredCodexUsage } from './providers/codex';
import { fetchConfiguredCopilotUsage } from './providers/copilot';
import type { UsageRequestOptions } from './request';

export type AiUsageProviderDefinition = {
  id: string;
  family: ProviderFamily;
  name: string;
  fetch: () => Promise<ProviderResult>;
};

type UsageReader = {
  /** Its switch in config.json. */
  toggle: Exclude<keyof AiUsageConfig, 'copilot_credits'>;
  /** How the TUI loads it, refreshing a login that's about to expire. */
  load: (options: UsageRequestOptions) => Promise<ProviderResult>;
  /**
   * How JSON mode reads it. Claude Code's and Codex's file logins are refreshed and written back
   * when they're about to expire, as the usage protocol describes; nothing else is refreshed or
   * written, and the macOS Keychain is only ever read. Pi's Anthropic login and Claude Code's
   * answer null without one; the rest report themselves not configured.
   */
  read: (options: UsageRequestOptions & { signal: AbortSignal }) => Promise<ProviderResult | null>;
  /** Whether the TUI lists it at all on this machine. */
  available?: () => boolean;
};

/** Each account family visor reads, in the order the TUI lists them. */
export const USAGE_READERS: Record<ProviderUsageFamily, UsageReader> = {
  // Each Anthropic login is its own family: Pi's under Anthropic, and Claude Code's under its own.
  anthropic: {
    toggle: 'anthropic',
    load: fetchConfiguredAnthropicUsage,
    read: fetchReadOnlyAnthropicUsage,
  },
  'claude-code': {
    toggle: 'claude-code',
    load: fetchConfiguredClaudeCodeUsage,
    read: fetchReadOnlyClaudeCodeUsage,
    available: claudeCodeLoginAvailable,
  },
  codex: {
    toggle: 'openai',
    load: () => fetchConfiguredCodexUsage(),
    read: fetchConfiguredCodexUsage,
  },
  'github-copilot': {
    toggle: 'copilot',
    load: fetchConfiguredCopilotUsage,
    read: fetchConfiguredCopilotUsage,
  },
};

const families = Object.keys(USAGE_READERS).filter((key): key is ProviderUsageFamily =>
  Object.hasOwn(USAGE_READERS, key),
);

export const getAiUsageProviders = (toggles: AiUsageConfig): AiUsageProviderDefinition[] =>
  families.flatMap((family) => {
    const { toggle, load, available } = USAGE_READERS[family];

    if (!toggles[toggle] || (available && !available())) return [];

    const fetch = () => load({ copilotCredits: toggles.copilot_credits });

    return [{ ...STATIC_USAGE_PROVIDERS[family], fetch }];
  });
