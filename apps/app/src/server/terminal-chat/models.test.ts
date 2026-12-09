import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';

import {
  canonicalModelId,
  contextWindowOf,
  createTerminalModelCatalog,
  parseAgyModelsOutput,
  parseCodexModelsCache,
  parseOpenCodeModelsOutput,
} from './models';

describe('contextWindowOf', () => {
  test('reads a 1M window for Claude from 4.6 on, and for its aliases', () => {
    expect(contextWindowOf('claude', 'claude-opus-5-5')).toBe(1_000_000);
    expect(contextWindowOf('claude', 'claude-sonnet-4-6')).toBe(1_000_000);
    expect(contextWindowOf('claude', 'opus')).toBe(1_000_000);
    expect(contextWindowOf('pi', 'anthropic/claude-haiku-5-5')).toBe(1_000_000);
  });

  test('keeps 200k for Claude 3 through 4.5 unless the model asks for 1M', () => {
    expect(contextWindowOf('claude', 'claude-sonnet-4-5-20250929')).toBe(200_000);
    expect(contextWindowOf('claude', 'claude-sonnet-4-20250514')).toBe(200_000);
    expect(contextWindowOf('claude', 'claude-3-5-sonnet-20241022')).toBe(200_000);
    expect(contextWindowOf('claude', 'claude-sonnet-4-5[1m]')).toBe(1_000_000);
  });
});

describe('parseAgyModelsOutput', () => {
  test('strips spinner carriage returns and parses id/label rows', () => {
    const raw = [
      '\r⠋ Fetching available models...\r⠙ Fetching available models...\rgemini-4-neon-high             Gemini 4 Neon (High)',
      'gemini-4-neon-xhigh            Gemini 4 Neon (XHigh)',
      'claude-opus-5-5-high           Claude Opus 5.5 (High)',
      '',
    ].join('\n');

    expect(parseAgyModelsOutput(raw)).toEqual([
      { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
      { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
      { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
    ]);
  });
});

describe('parseCodexModelsCache', () => {
  test('extracts unique slug/display_name entries and ignores invalid json', () => {
    expect(
      parseCodexModelsCache(
        JSON.stringify({
          models: [
            { slug: 'gpt-5.4', display_name: 'GPT-5.4' },
            { slug: 'gpt-5.4', display_name: 'Duplicate' },
            { id: 'o3', name: 'o3' },
          ],
        }),
      ),
    ).toEqual([
      { id: 'gpt-5.4', label: 'GPT-5.4' },
      { id: 'o3', label: 'o3' },
    ]);

    expect(parseCodexModelsCache('{broken')).toEqual([]);
  });
});

describe('parseOpenCodeModelsOutput', () => {
  test('extracts unique provider/model rows and ignores noise lines', () => {
    const raw = [
      'github-copilot/claude-opus-5.5',
      'github-copilot/claude-opus-5.5',
      'openai/gpt-5.4',
      'not a model line',
      '',
    ].join('\n');

    expect(parseOpenCodeModelsOutput(raw)).toEqual([
      { id: 'github-copilot/claude-opus-5.5', label: 'claude-opus-5.5' },
      { id: 'openai/gpt-5.4', label: 'gpt-5.4' },
    ]);
  });
});

describe('createTerminalModelCatalog', () => {
  afterEach(() => setSystemTime());

  test('lists the active model first when the CLI does not, and names it by its listed id', async () => {
    const listed = Promise.withResolvers<void>();

    const catalog = createTerminalModelCatalog({
      runAgyModels: async () => 'gemini-4-neon-xhigh   Gemini 4 Neon (XHigh)\n',
    });

    catalog.peek('antigravity', '/tmp', undefined, listed.resolve);
    await listed.promise;

    expect(catalog.peek('antigravity', '/tmp', 'claude-opus-4-6').models).toEqual([
      { id: 'claude-opus-4-6', label: 'Opus 4.6' },
      { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
    ]);
    expect(
      canonicalModelId(
        catalog.peek('antigravity', '/tmp', undefined).models,
        'Gemini 4 Neon (XHigh)',
      ),
    ).toBe('gemini-4-neon-xhigh');
    expect(catalog.peek('antigravity', '/tmp', 'Gemini 4 Neon (XHigh)')).toEqual({
      models: [{ id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' }],
      model: 'gemini-4-neon-xhigh',
    });
  });

  test('refreshes the cache in the background', async () => {
    const loaded = Promise.withResolvers<void>();

    const catalog = createTerminalModelCatalog({
      runAgyModels: async () => 'gemini-4-argon-high   Gemini 4 Argon (High)\n',
    });

    const initial = catalog.peek('antigravity', '/tmp', 'gemini-4-neon-high', loaded.resolve);

    expect(initial.models.some((entry) => entry.id === 'gemini-4-neon-high')).toBe(true);
    expect(initial.model).toBe('gemini-4-neon-high');

    await loaded.promise;

    const refreshed = catalog.peek('antigravity', '/tmp', 'Gemini 4 Argon (High)');

    expect(refreshed).toEqual({
      models: [{ id: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)' }],
      model: 'gemini-4-argon-high',
    });
  });

  test('retries empty CLI model fetches after the short failure TTL rather than locking for the full TTL', async () => {
    let calls = 0;
    const firstLoad = Promise.withResolvers<void>();
    const secondLoad = Promise.withResolvers<void>();

    const catalog = createTerminalModelCatalog({
      runAgyModels: async () => {
        calls += 1;

        return calls === 1 ? '' : 'gemini-4-argon-high   Gemini 4 Argon (High)\n';
      },
    });

    catalog.peek('antigravity', '/tmp', undefined, firstLoad.resolve);
    await firstLoad.promise;

    // oxlint-disable-next-line visor/comments -- TTLs are set in the catalog module
    // A minute on: past the failure TTL, well inside the full one.
    setSystemTime(new Date(Date.now() + 60_000));
    catalog.peek('antigravity', '/tmp', undefined, secondLoad.resolve);
    await secondLoad.promise;

    expect(calls).toBe(2);
    expect(catalog.peek('antigravity', '/tmp', undefined).models).toEqual([
      { id: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)' },
    ]);
  });

  test("reads a pi model's window from pi's catalog and guesses one it doesn't list", async () => {
    const loaded = Promise.withResolvers<void>();

    const catalog = createTerminalModelCatalog({
      piModels: async () => [{ id: 'fixture/aperture', label: 'Aperture', contextWindow: 123_456 }],
    });

    catalog.peek('pi', '/tmp', undefined, loaded.resolve);
    await loaded.promise;

    expect(catalog.peek('pi', '/tmp', 'fixture/aperture').models).toEqual([
      { id: 'fixture/aperture', label: 'Aperture' },
    ]);
    expect(catalog.contextWindow('pi', 'fixture/aperture')).toBe(123_456);
    expect(catalog.contextWindow('pi', 'anthropic/claude-haiku-5-5')).toBe(1_000_000);
  });
});
