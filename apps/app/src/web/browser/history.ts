import { persistedStore } from '@visor/ui/state/persisted';

const LIMIT = 100;

export type Visit = { url: string; title: string; favicon?: string };

type History = { visits: Visit[] };

const isVisit = (value: unknown): value is Visit =>
  Boolean(value) &&
  typeof value === 'object' &&
  typeof (value as Visit).url === 'string' &&
  typeof (value as Visit).title === 'string';

const isHistory = (value: unknown): value is History =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as History).visits) &&
  (value as History).visits.every(isVisit);

/**
 * The pages the pane has shown. It stays in localStorage rather than IndexedDB, since the address
 * bar reads it as it opens, and it's capped at a hundred visits.
 */
export const browserHistory = persistedStore<History>({
  key: 'visor:browser:history',
  defaults: { visits: [] },
  accept: isHistory,
});

/** What a typed address opens: `localhost:3000` is a host and port, not a scheme, so it gets `http://`. */
export const typedAddress = (value: string) => {
  if (/^[^/:\s]+:\d+(?:[/?#]|$)/.test(value)) return `http://${value}`;

  return /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `http://${value}`;
};

// One address per page, so `localhost:3000` and `localhost:3000/` are the same visit.
const normalized = (url: string) => {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
};

/** The pages the pane has shown, newest first, once each. Without storage it lasts for the page. */
export const addressHistory = (): Visit[] => {
  const seen = new Set<string>();

  return browserHistory.getState().visits.flatMap((visit) => {
    const url = normalized(visit.url);

    if (seen.has(url)) return [];

    seen.add(url);

    return [{ ...visit, url }];
  });
};

/** A page the pane showed; what was typed isn't kept, since it may only redirect here. */
export const rememberAddress = (address: string, title = '', favicon?: string) => {
  if (!/^https?:/.test(address)) return;

  const url = normalized(address);
  const previous = addressHistory();
  const known = previous.find((visit) => visit.url === url);
  const icon = favicon ?? known?.favicon;

  const next = [
    { url, title: title || known?.title || '', ...(icon ? { favicon: icon } : {}) },
    ...previous.filter((visit) => visit.url !== url),
  ].slice(0, LIMIT);

  browserHistory.setState({ visits: next });
};

/** Visits whose address or title has the typed text, best first, leaving out the page shown. */
export const matchingVisits = (visits: Visit[], typed: string, current = '') => {
  const text = typed.trim().toLowerCase();
  const others = visits.filter((visit) => visit.url !== normalized(current));

  if (!text) return others.slice(0, 8);

  return others
    .filter(
      (visit) => visit.url.toLowerCase().includes(text) || visit.title.toLowerCase().includes(text),
    )
    .slice(0, 8);
};
