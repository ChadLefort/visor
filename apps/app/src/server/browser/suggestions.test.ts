import { describe, expect, test } from 'bun:test';

import { SEARCH_ENGINES, searchEngineOf } from '@visor/shared/browser/search-engine';

import { createBrowserSuggestions } from './suggestions';

const suggestions = (
  fetch: (input: string) => Promise<Response>,
  engine = searchEngineOf(undefined),
) => createBrowserSuggestions({ engine: async () => engine, fetch });

describe('createBrowserSuggestions', () => {
  test('returns empty suggestions without fetching for blank queries', async () => {
    let called = false;

    const suggest = suggestions(async () => {
      called = true;

      return Response.json([]);
    });

    const result = await suggest('   ', new AbortController().signal);

    expect(called).toBe(false);
    expect(result).toEqual({ suggestions: [] });
  });

  test('parses OpenSearch JSON list, deduplicates, and caps results', async () => {
    let requestedUrl = '';

    const suggest = suggestions(async (input) => {
      requestedUrl = input;

      return Response.json([
        'c',
        [
          'chat gpt',
          'canva',
          'Canva',
          'copilot',
          'cbs sports',
          'calculator',
          'calendar',
          'cnn',
          'chase',
          'costco',
        ],
      ]);
    });

    const result = await suggest('c', new AbortController().signal);

    expect(requestedUrl).toBe('https://duckduckgo.com/ac/?type=list&q=c');
    expect(result.suggestions).toEqual([
      'chat gpt',
      'canva',
      'copilot',
      'cbs sports',
      'calculator',
      'calendar',
      'cnn',
      'chase',
    ]);
  });

  test('falls back to empty suggestions when the upstream request fails', async () => {
    const suggest = suggestions(async () => {
      throw new Error('offline');
    });

    const result = await suggest('visor', new AbortController().signal);

    expect(result.suggestions).toEqual([]);
  });

  const ASKED = {
    duckduckgo: ['https://duckduckgo.com/ac/?type=list&q=cake%20%26%20c%23'],
    google: ['https://www.google.com/complete/search?client=firefox&q=cake%20%26%20c%23'],
    bing: ['https://www.bing.com/osjson.aspx?query=cake%20%26%20c%23'],
    brave: [],
  };

  test.each([...SEARCH_ENGINES])('with $name chosen, asks no other engine', async (engine) => {
    const asked: string[] = [];

    const suggest = suggestions(async (input) => {
      asked.push(input);

      return Response.json(['', ['answer']]);
    }, engine);

    await suggest('cake & c#', new AbortController().signal);
    expect(asked).toEqual(ASKED[engine.id]);
  });

  test('drops an answer from the engine used before a switch', async () => {
    let engine = searchEngineOf('google');

    const suggest = createBrowserSuggestions({
      engine: async () => engine,
      fetch: async () => {
        engine = searchEngineOf('bing');

        return Response.json(['', ['answer']]);
      },
    });

    expect(await suggest('cake', new AbortController().signal)).toEqual({ suggestions: [] });
  });
});
