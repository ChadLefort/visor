import { costLabel } from '@visor/shared/models/session-usage';
import type { UsageSpend } from '@visor/shared/models/usage-history';

import type { Total } from './UsageTotals';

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

const changeLabel = ({ cost, previousCost }: UsageSpend, days: number) => {
  if (previousCost <= 0) return undefined;

  const change = Math.round(((cost - previousCost) / previousCost) * 100);

  return `${change > 0 ? '+' : ''}${change}% on the ${days} days before`;
};

export const spendTotal = (spend: UsageSpend, days: number): Total => {
  const total = { label: 'Spend', value: costLabel(spend.cost) };

  if (spend.outsideCost > 0) {
    return { ...total, detail: `${costLabel(spend.outsideCost)} outside Visor` };
  }

  const change = changeLabel(spend, days);

  return { ...total, ...(change ? { detail: change, tone: 'up' } : {}) };
};
