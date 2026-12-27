import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

import { BROWSER_HISTORY_KEY } from './history-key';

const LIMIT = 100;

const VisitSchema = z.object({
  url: z.string(),
  title: z.string(),
  favicon: z.optional(z.string()),
});

export type Visit = z.infer<typeof VisitSchema>;

const HistorySchema = z.object({ visits: z.array(VisitSchema) });

const browserHistory = persistedStore<z.infer<typeof HistorySchema>>({
  key: BROWSER_HISTORY_KEY,
  defaults: { visits: [] },
  schema: HistorySchema,
});

const normalized = (url: string) => URL.parse(url)?.href ?? url;

export const addressHistory = (): Visit[] => {
  const seen = new Set<string>();

  return browserHistory.getState().visits.flatMap((visit) => {
    const url = normalized(visit.url);

    if (seen.has(url)) return [];

    seen.add(url);

    return [{ ...visit, url }];
  });
};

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
