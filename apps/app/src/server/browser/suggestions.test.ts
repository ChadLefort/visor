import { describe, expect, test } from 'bun:test';

import { createBrowserSuggestions } from './suggestions';

describe('createBrowserSuggestions', () => {
  test('returns empty suggestions without fetching for blank queries', async () => {
    let called = false;

    const suggest = createBrowserSuggestions(async () => {
      called = true;

      return Response.json([]);
    });

    const result = await suggest('   ', new AbortController().signal);

    expect(called).toBe(false);
    expect(result).toEqual({ suggestions: [] });
  });

  test('parses OpenSearch JSON list, deduplicates, and caps results', async () => {
    let requestedUrl = '';

    const suggest = createBrowserSuggestions(async (input) => {
      requestedUrl = String(input);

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
    const suggest = createBrowserSuggestions(async () => {
      throw new Error('offline');
    });

    const result = await suggest('visor', new AbortController().signal);

    expect(result.suggestions).toEqual([]);
  });
});
