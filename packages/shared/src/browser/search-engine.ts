import * as z from 'zod/mini';

import { isLocalHost } from '../sites/sites';

// oxlint-disable-next-line visor/comments -- checked against each engine on 2026-12-22
// Brave has no suggestUrl because it answers Bun's requests with 429 "Request refused".
export const SEARCH_ENGINES = [
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrl: 'https://duckduckgo.com/?q={query}',
    suggestUrl: 'https://duckduckgo.com/ac/?type=list&q={query}',
  },
  {
    id: 'google',
    name: 'Google',
    searchUrl: 'https://www.google.com/search?q={query}',
    suggestUrl: 'https://www.google.com/complete/search?client=firefox&q={query}',
  },
  {
    id: 'bing',
    name: 'Bing',
    searchUrl: 'https://www.bing.com/search?q={query}',
    suggestUrl: 'https://www.bing.com/osjson.aspx?query={query}',
  },
  {
    id: 'brave',
    name: 'Brave',
    searchUrl: 'https://search.brave.com/search?q={query}',
  },
] as const;

export type SearchEngine = (typeof SEARCH_ENGINES)[number];

export const DEFAULT_SEARCH_ENGINE: SearchEngine = SEARCH_ENGINES[0];

export const SearchEngineIdSchema = z.enum(SEARCH_ENGINES.map(({ id }) => id));

export const searchEngineOf = (id: unknown): SearchEngine =>
  SEARCH_ENGINES.find((engine) => engine.id === id) ?? DEFAULT_SEARCH_ENGINE;

const filled = (address: string, words: string) =>
  address.replace('{query}', () => encodeURIComponent(words.trim()));

export const searchAddress = (engine: SearchEngine, words: string) =>
  filled(engine.searchUrl, words);

export const suggestAddress = (engine: SearchEngine, words: string) =>
  'suggestUrl' in engine ? filled(engine.suggestUrl, words) : undefined;

const HOST_AND_PORT = /^[^/:\s]+:\d+(?:[/?#]|$)/;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;
const WEB_ADDRESS = /^https?:\/\/[^/?#]/i;

export const typedAddress = (typed: string): string | undefined => {
  const value = typed.trim();

  if (!value || /\s/.test(value)) return undefined;

  const hasPort = HOST_AND_PORT.test(value);

  if (!hasPort && SCHEME.test(value)) {
    return WEB_ADDRESS.test(value) && URL.canParse(value) ? value : undefined;
  }

  if (!URL.canParse(`http://${value}`)) return undefined;

  const [host = ''] = value.toLowerCase().split(/[/?#]/, 1);

  if (hasPort || isLocalHost(host)) return `http://${value}`;

  return host.split('.').filter(Boolean).length > 1 ? `https://${value}` : undefined;
};

export const typedDestination = (typed: string, engine: SearchEngine) =>
  typedAddress(typed) ?? searchAddress(engine, typed);
