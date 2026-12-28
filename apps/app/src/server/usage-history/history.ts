import { parseDate } from '@internationalized/date';
import { USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type {
  UsageHistory,
  UsageModel,
  UsagePlace,
  UsageProviderHistory,
  UsageRange,
  UsageSeries,
  UsageSpend,
} from '@visor/shared/models/usage-history';

import { cacheHitPercent } from '~/server/runtime/snapshot/session-usage';

import type { DayUsage, UsageCounts } from './ledger';

export type ChatSpend = {
  key: string;
  title: string;
  project?: string;
  days: DayUsage[];
  outside?: true;
  instance?: string;
};

const VM_WORK = 'vm:';

export const vmWorkKey = (vm: string) => `${VM_WORK}${vm}`;

export type UsageNames = {
  provider: (provider: string) => string;
  model: (provider: string, modelId: string) => string;
};

type Window = { range: UsageRange; today: string; names: UsageNames };

type Spent = UsageCounts & {
  chat: ChatSpend;
  day: string;
  provider: string;
  modelId: string;
};

const PLACES_SHOWN = 3;

const rangeDays = (today: string, count: number) => {
  const end = parseDate(today);
  const day = (back: number) => end.subtract({ days: back }).toString();

  return {
    days: Array.from({ length: count }, (_, index) => day(count - 1 - index)),
    previous: new Set(Array.from({ length: count }, (_, index) => day(count + index))),
  };
};

const splitKey = (key: string) => {
  const [provider = '', ...rest] = key.split('/');

  return { provider, modelId: rest.join('/') };
};

const spentIn = (chats: readonly ChatSpend[], days: ReadonlySet<string>) =>
  chats.flatMap((chat) =>
    chat.days.flatMap((usage) =>
      [...usage].flatMap(([day, models]) =>
        days.has(day)
          ? [...models].map(([key, counts]): Spent => ({
              ...counts,
              ...splitKey(key),
              chat,
              day,
            }))
          : [],
      ),
    ),
  );

const sum = (items: readonly Spent[], read: (item: Spent) => number) =>
  items.reduce((total, item) => total + read(item), 0);

const outsideOf = (items: readonly Spent[]) => items.filter((item) => item.chat.outside);

const visorsOwn = (items: readonly Spent[]) => items.filter((item) => !item.chat.outside);

const tokensOf = (items: readonly Spent[]) => ({
  input: sum(items, (item) => item.input),
  output: sum(items, (item) => item.output),
  cacheRead: sum(items, (item) => item.cacheRead),
  cacheWrite: sum(items, (item) => item.cacheWrite),
});

const spendOf = (items: readonly Spent[], before: readonly Spent[]): UsageSpend => {
  const tokens = tokensOf(items);
  const hits = cacheHitPercent(tokens.input, tokens.cacheRead, tokens.cacheWrite);

  return {
    cost: sum(items, (item) => item.cost),
    outsideCost: sum(outsideOf(items), (item) => item.cost),
    previousCost: sum(before, (item) => item.cost),
    tokens,
    ...(hits === undefined ? {} : { cacheHitPercent: hits }),
    conversations: new Set(items.map((item) => item.chat.key)).size,
  };
};

const groupBy = (items: readonly Spent[], key: (item: Spent) => string) => {
  const groups = new Map<string, Spent[]>();

  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);

  return [...groups].toSorted(
    ([, a], [, b]) => sum(b, (item) => item.cost) - sum(a, (item) => item.cost),
  );
};

const daily = (items: readonly Spent[], days: readonly string[], read: (item: Spent) => number) => {
  const byDay = new Map<string, number>();

  for (const item of items) byDay.set(item.day, (byDay.get(item.day) ?? 0) + read(item));

  return days.map((day) => byDay.get(day) ?? 0);
};

const share = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

const modelsOf = (
  items: readonly Spent[],
  days: readonly string[],
  names: UsageNames,
  total: number,
): UsageModel[] =>
  groupBy(items, (item) => `${item.provider}/${item.modelId}`).map(([, spent]) => {
    const { provider, modelId } = spent[0] ?? { provider: '', modelId: '' };
    const { cost, tokens, cacheHitPercent: hits, conversations } = spendOf(spent, []);

    return {
      provider,
      modelId,
      name: names.model(provider, modelId),
      cost,
      tokens,
      ...(hits === undefined ? {} : { cacheHitPercent: hits }),
      conversations,
      share: share(cost, total),
      dailyCost: daily(spent, days, (item) => item.cost),
    };
  });

const busiestOf = (items: readonly Spent[], days: readonly string[]) => {
  const costs = daily(items, days, (item) => item.cost);
  const most = Math.max(0, ...costs);
  const day = days[costs.indexOf(most)];

  return most > 0 && day ? { day, cost: most } : undefined;
};

const placesOf = (items: readonly Spent[]): UsagePlace[] => {
  const projects = groupBy(
    items.filter((item) => item.chat.project),
    (item) => item.chat.project ?? '',
  ).map(([name, spent]): UsagePlace => ({
    kind: 'project',
    name,
    cost: sum(spent, (item) => item.cost),
  }));

  const conversations = groupBy(visorsOwn(items), (item) => item.chat.key).map(
    ([key, spent]): UsagePlace => {
      const instance = spent[0]?.chat.instance;

      return {
        kind: 'conversation',
        name: spent[0]?.chat.title ?? key,
        ...(instance ? { instance } : key.startsWith(VM_WORK) ? {} : { key }),
        cost: sum(spent, (item) => item.cost),
      };
    },
  );

  return [...projects.slice(0, PLACES_SHOWN), ...conversations.slice(0, PLACES_SHOWN)].filter(
    (place) => place.cost > 0,
  );
};

const windowOf = (chats: readonly ChatSpend[], { range, today }: Window, provider?: string) => {
  const { days, previous } = rangeDays(today, USAGE_RANGE_DAYS[range]);
  const mine = (item: Spent) => provider === undefined || item.provider === provider;

  return {
    days,
    current: spentIn(chats, new Set(days)).filter(mine),
    // oxlint-disable-next-line visor/comments -- Claude Code deletes logs after 30 days
    // Agents delete their old logs, so only Visor's own spend can be compared with the days before.
    before: visorsOwn(spentIn(chats, previous)).filter(mine),
  };
};

const seriesOf = (
  provider: string,
  label: string,
  items: readonly Spent[],
  days: readonly string[],
): UsageSeries[] => {
  const cost = (spent: readonly Spent[]) => daily(spent, days, (item) => item.cost);
  const own = visorsOwn(items);
  const outside = outsideOf(items);

  return [
    ...(own.length ? [{ provider, name: label, outside: false, dailyCost: cost(own) }] : []),
    ...(outside.length
      ? [{ provider, name: `${label} outside Visor`, outside: true, dailyCost: cost(outside) }]
      : []),
  ];
};

export const usageOverview = (chats: readonly ChatSpend[], window: Window): UsageHistory => {
  const { days, current, before } = windowOf(chats, window);
  const totals = spendOf(current, before);
  const [topModel] = modelsOf(current, days, window.names, totals.cost);
  const providers = groupBy(current, (item) => item.provider);

  return {
    range: window.range,
    days,
    totals,
    ...(topModel ? { topModel } : {}),
    providers: providers.map(([provider, spent]) => ({
      provider,
      label: window.names.provider(provider),
      spend: spendOf(
        spent,
        before.filter((item) => item.provider === provider),
      ),
      dailyCost: daily(spent, days, (item) => item.cost),
    })),
    series: providers.flatMap(([provider, spent]) =>
      seriesOf(provider, window.names.provider(provider), spent, days),
    ),
  };
};

export const providerHistory = (
  chats: readonly ChatSpend[],
  provider: string,
  window: Window,
): UsageProviderHistory => {
  const { days, current, before } = windowOf(chats, window, provider);
  const totals = spendOf(current, before);
  const busiest = busiestOf(current, days);

  return {
    provider,
    label: window.names.provider(provider),
    range: window.range,
    days,
    totals,
    ...(busiest ? { busiest } : {}),
    models: modelsOf(current, days, window.names, totals.cost),
    dailyTokens: {
      input: daily(current, days, (item) => item.input),
      output: daily(current, days, (item) => item.output),
      cacheRead: daily(current, days, (item) => item.cacheRead),
      cacheWrite: daily(current, days, (item) => item.cacheWrite),
    },
    places: placesOf(current),
  };
};
