import { describe, expect, test } from 'bun:test';

import {
  canonicalModelId,
  createTerminalModelCatalog,
  mergeActiveModel,
  parseAgyModelsOutput,
  parseCodexModelsCache,
  parseOpenCodeModelsOutput,
} from './models';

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

describe('mergeActiveModel and createTerminalModelCatalog', () => {
  test('prepends active model when absent and refreshes cache in background', async () => {
    expect(mergeActiveModel([{ id: 'sonnet', label: 'Claude Sonnet' }], 'claude-opus-4-6')).toEqual(
      [
        { id: 'claude-opus-4-6', label: 'claude-opus-4-6' },
        { id: 'sonnet', label: 'Claude Sonnet' },
      ],
    );

    const agyModels = [{ id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' }];

    expect(canonicalModelId(agyModels, 'Gemini 4 Neon (XHigh)')).toBe('gemini-4-neon-xhigh');
    expect(mergeActiveModel(agyModels, 'Gemini 4 Neon (XHigh)')).toEqual(agyModels);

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
      ttlMs: 60_000,
      failureTtlMs: 0,
      runAgyModels: async () => {
        calls += 1;

        return calls === 1 ? '' : 'gemini-4-argon-high   Gemini 4 Argon (High)\n';
      },
    });

    catalog.peek('antigravity', '/tmp', undefined, firstLoad.resolve);
    await firstLoad.promise;

    catalog.peek('antigravity', '/tmp', undefined, secondLoad.resolve);
    await secondLoad.promise;

    expect(calls).toBe(2);
    expect(catalog.peek('antigravity', '/tmp', undefined).models).toEqual([
      { id: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)' },
    ]);
  });
});
