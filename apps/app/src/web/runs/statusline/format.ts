import type { AgentStatus } from '@visor/shared/chats/conversation';
import type { ProviderUsageRead } from '@visor/shared/models/provider-usage';
import { formatTokens } from '@visor/shared/models/usage-labels';

export const contextText = (context: AgentStatus['context']) => {
  const capacity = context.window !== null && context.window > 0 ? context.window : undefined;

  if (context.tokens === null) return 'n/a';

  if (capacity) return `${Math.round((context.tokens / capacity) * 100)}%`;

  return formatTokens(context.tokens);
};

export const limitsLabel = (usage?: ProviderUsageRead) => {
  if (!usage) return 'Limits unavailable';

  if (usage.state === 'loading') return 'Limits loading';

  if (usage.state === 'error') return 'Limits error';

  if (usage.state !== 'ready' || !usage.account) return 'Limits unavailable';

  return `Limits${usage.stale ? ' · stale' : ''}`;
};
