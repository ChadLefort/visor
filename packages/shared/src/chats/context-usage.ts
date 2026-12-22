import { formatTokens } from '../models/usage-labels';
import type { ContextSnapshot } from './conversation';

export const contextPercent = (context: ContextSnapshot) => {
  if (
    context.tokens === null ||
    !Number.isFinite(context.tokens) ||
    context.window === null ||
    !Number.isFinite(context.window) ||
    context.window <= 0
  ) {
    return null;
  }

  return Math.max(0, Math.min(100, (context.tokens / context.window) * 100));
};

export const contextText = (context: ContextSnapshot) => {
  const capacity = context.window !== null && context.window > 0 ? context.window : undefined;

  if (context.tokens === null) return 'n/a';

  if (capacity) return `${Math.round((context.tokens / capacity) * 100)}%`;

  return formatTokens(context.tokens);
};
