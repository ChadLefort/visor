import type { SessionUsage } from '@visor/shared/types';

export const formatCost = (cost: number) => {
  if (cost > 0 && cost < 0.01) return '<$0.01';

  return `$${cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const cacheHitRate = ({ input, cacheRead, cacheWrite }: SessionUsage) => {
  const prompt = input + cacheRead + cacheWrite;

  return prompt > 0 ? Math.round((cacheRead / prompt) * 100) : undefined;
};
