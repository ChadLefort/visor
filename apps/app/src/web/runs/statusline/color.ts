import type { AgentStatus } from '@visor/shared/conversation';

// Visor's status line colors, from the theme.
const COLORS = {
  text: 'var(--text)',
  blue: 'var(--blue)',
  cyan: 'var(--cyan)',
  magenta: 'var(--purple)',
  red: 'var(--red)',
  yellow: 'var(--yellow)',
  green: 'var(--teal)',
} as const;

export const thinkingColor = (level: string) => {
  switch (level) {
    case 'minimal':
      return COLORS.blue;
    case 'low':
      return COLORS.cyan;
    case 'medium':
      return COLORS.magenta;
    case 'high':
    case 'xhigh':
      return COLORS.red;
    default:
      return COLORS.text;
  }
};

/** Usage close enough to a limit to warn about, in red. */
export const nearLimit = (percent: number | null) => percent !== null && percent > 75;

export const usageColor = (percent: number | null) => {
  if (percent === null || !Number.isFinite(percent)) return COLORS.text;

  if (nearLimit(percent)) return COLORS.red;

  if (percent > 50) return COLORS.yellow;

  return COLORS.green;
};

export const contextPercent = (context: AgentStatus['context']) => {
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

export const contextColor = (percent: number | null) => {
  if (percent === null || !Number.isFinite(percent)) return COLORS.text;

  if (percent > 85) return COLORS.red;

  if (percent > 65) return COLORS.yellow;

  return COLORS.green;
};
