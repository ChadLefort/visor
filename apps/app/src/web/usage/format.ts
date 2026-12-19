import type { UsageSpend } from '@visor/shared/models/usage-history';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const wholeMoney = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

const longDay = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

export const formatCost = (cost: number) =>
  cost > 0 && cost < 0.01 ? '<$0.01' : money.format(cost);

export const formatAxisCost = (cost: number) =>
  cost < 10 ? money.format(cost) : wholeMoney.format(cost);

export const totalTokens = ({ tokens }: Pick<UsageSpend, 'tokens'>) =>
  tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite;

const dateOf = (day: string) => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);

  return new Date(year, month - 1, date);
};

export const dayLabel = (day: string) => shortDay.format(dateOf(day));

export const longDayLabel = (day: string) => longDay.format(dateOf(day));

export const changeLabel = ({ cost, previousCost }: UsageSpend, days: number) => {
  if (previousCost <= 0) return undefined;

  const change = Math.round(((cost - previousCost) / previousCost) * 100);

  return `${change > 0 ? '+' : ''}${change}% on the ${days} days before`;
};
