import { type ReactNode, useState } from 'react';

/** The conversations a tool reaches: every one, or only those in a project and tickets, or not. */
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
  /** What its row says, cut to a line. */
  brief: string;
  /** All it says, which its detail shows whole. */
  description: string;
  on: boolean;
  /** Set when it can't be switched: what its lock is called, and the detail's line for it. */
  lock?: { label: string; note: string };
  /** Only tools have one. */
  scope?: Scope;
  /** About what it adds to each request it's in, where that's known. */
  tokens?: number;
  facts: Fact[];
};

export type CapabilityGroup = {
  id: string;
  /** None for a list that isn't grouped, whose rows stand on their own. */
  title?: string;
  items: CapabilityItem[];
};

/** A description's first sentence. */
export const summary = (description: string) =>
  /^[\s\S]*?[.!?](?=\s|$)/.exec(description)?.[0] ?? description;

const compactNumber = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** A token count as the list shows it, like 415 or 5.1K. */
export const compact = (tokens: number) => compactNumber.format(tokens);

/** What the items left on add, in tokens. */
export const tokensOn = (items: readonly CapabilityItem[]) =>
  items.reduce((total, item) => total + (item.on ? (item.tokens ?? 0) : 0), 0);

/** How many a group has and how many are on, like "24 tools, 23 on". */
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

/** A list's search, menu choices and open row. */
export type ListView = { filter: string; show: Show; scope?: Scope; picked?: string };

const FRESH: ListView = { filter: '', show: 'all' };

/** Each list's view by its label, which the page keeps while another of its tabs shows. */
export type ListViews = {
  of: (label: string) => ListView;
  change: (label: string, change: Partial<ListView>) => void;
};

/** The page's lists' views, kept for as long as the page is open. */
export const useListViews = (): ListViews => {
  const [views, setViews] = useState<Readonly<Record<string, ListView>>>({});

  return {
    of: (label) => views[label] ?? FRESH,
    change: (label, change) =>
      setViews((now) => ({ ...now, [label]: { ...(now[label] ?? FRESH), ...change } })),
  };
};
