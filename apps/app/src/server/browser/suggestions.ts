import { SEARCH_ENGINE } from '@visor/shared/browser/search-engine';

export type BrowserSuggestionsResult = { suggestions: string[] };

export type BrowserSuggestions = (
  query: string,
  signal: AbortSignal,
) => Promise<BrowserSuggestionsResult>;

const SUGGESTION_LIMIT = 8;
const MAX_QUERY_LENGTH = 200;
const TIMEOUT_MS = 3000;

const none: BrowserSuggestionsResult = { suggestions: [] };

const parseOpenSearchList = (payload: unknown): string[] => {
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) return [];

  const seen = new Set<string>();
  const results: string[] = [];

  for (const item of payload[1]) {
    if (typeof item !== 'string') continue;

    const text = item.trim();
    const key = text.toLowerCase();

    if (!text || seen.has(key)) continue;

    seen.add(key);
    results.push(text);

    if (results.length >= SUGGESTION_LIMIT) break;
  }

  return results;
};

type SuggestFetch = (input: string, init?: RequestInit) => Promise<Response>;

export const createBrowserSuggestions = (fetchImpl: SuggestFetch = fetch): BrowserSuggestions => {
  return async (rawQuery, signal) => {
    const query = rawQuery.trim().slice(0, MAX_QUERY_LENGTH);

    if (!query || signal.aborted) return none;

    try {
      const response = await fetchImpl(
        SEARCH_ENGINE.suggestUrl.replace('{query}', encodeURIComponent(query)),
        {
          signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
          headers: { Accept: 'application/json' },
        },
      );

      if (!response.ok) return none;

      const payload: unknown = await response.json();

      return { suggestions: parseOpenSearchList(payload) };
    } catch {
      return none;
    }
  };
};
