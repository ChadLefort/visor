import { useState } from 'react';
import type { ReactNode } from 'react';

export type Scope = 'every' | 'development' | 'personal';

export const SCOPES: { id: Scope; label: string }[] = [
  { id: 'every', label: 'Every chat' },
  { id: 'development', label: 'Project chats and tickets' },
  { id: 'personal', label: 'General chats' },
];

export type Show = 'all' | 'on' | 'off';

export type Fact = { label: string; value: ReactNode };

export type CapabilityItem = {
  name: string;
  brief: string;
  description: string;
  on: boolean;
  lock?: { label: string; note: string };
  scope?: Scope;
  tokens?: number;
  facts: Fact[];
};

export type CapabilityGroup = {
  id: string;
  title?: string;
  items: CapabilityItem[];
};

export const summary = (description: string) =>
  /^[\s\S]*?[.!?](?=\s|$)/.exec(description)?.[0] ?? description;

const compactNumber = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export const compact = (tokens: number) => compactNumber.format(tokens);

export const tokensOn = (items: readonly CapabilityItem[]) =>
  items.reduce((total, item) => total + (item.on ? (item.tokens ?? 0) : 0), 0);

export const countLine = (
  items: readonly CapabilityItem[],
  [one, many]: readonly [string, string],
) => {
  const on = items.filter((item) => item.on).length;
  const all = `${items.length} ${items.length === 1 ? one : many}`;

  if (items.length === 1) return `${all}, ${on ? 'on' : 'off'}`;

  if (on === items.length) return `${all}, all on`;

  return `${all}, ${on || 'none'} on`;
};

export const shows = (item: CapabilityItem, show: Show, scope: Scope | undefined) =>
  (show === 'all' || item.on === (show === 'on')) && (!scope || item.scope === scope);

export const matches = (item: CapabilityItem, query: string) =>
  `${item.name} ${item.brief} ${item.description}`.toLowerCase().includes(query);

export type ListView = { filter: string; show: Show; scope?: Scope; picked?: string };

const FRESH: ListView = { filter: '', show: 'all' };

export type ListViews = {
  of: (label: string) => ListView;
  change: (label: string, change: Partial<ListView>) => void;
};

export const useListViews = (): ListViews => {
  const [views, setViews] = useState<Readonly<Record<string, ListView>>>({});

  return {
    of: (label) => views[label] ?? FRESH,
    change: (label, change) =>
      setViews((now) => ({ ...now, [label]: { ...(now[label] ?? FRESH), ...change } })),
  };
};
