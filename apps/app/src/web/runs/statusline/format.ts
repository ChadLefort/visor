import type { AgentStatus } from '@visor/shared/conversation';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** The status line's context: a percentage of the window, or the tokens when it isn't known. */
export const contextText = (context: AgentStatus['context']) => {
  const capacity = context.window !== null && context.window > 0 ? context.window : undefined;

  if (context.tokens === null) return 'n/a';

  if (capacity) return `${Math.round((context.tokens / capacity) * 100)}%`;

  return compact.format(context.tokens).toLowerCase();
};

export const limitsLabel = (usage?: ProviderUsageSnapshot) => {
  if (!usage) return 'Limits unavailable';

  if (usage.state === 'loading') return 'Limits loading';

  if (usage.state === 'error') return 'Limits error';

  if (usage.state !== 'ready' || !usage.account) return 'Limits unavailable';

  return `Limits${usage.stale ? ' · stale' : ''}`;
};
