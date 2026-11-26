import { describe, expect, test } from 'bun:test';

import {
  createTerminalModelCatalog,
  mergeActiveModel,
  parseAgyModelsOutput,
  parseCodexModelsCache,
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

describe('mergeActiveModel and createTerminalModelCatalog', () => {
  test('prepends active model when absent and refreshes cache in background', async () => {
    expect(mergeActiveModel([{ id: 'sonnet', label: 'Claude Sonnet' }], 'claude-opus-4-6')).toEqual(
      [
        { id: 'claude-opus-4-6', label: 'claude-opus-4-6' },
        { id: 'sonnet', label: 'Claude Sonnet' },
      ],
    );

    let notified = false;

    const catalog = createTerminalModelCatalog({
      runAgyModels: async () => 'gemini-4-argon-high   Gemini 4 Argon (High)\n',
    });

    const initial = catalog.peek('antigravity', '/tmp', 'gemini-4-neon-high', () => {
      notified = true;
    });

    expect(initial.some((entry) => entry.id === 'gemini-4-neon-high')).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(notified).toBe(true);

    const refreshed = catalog.peek('antigravity', '/tmp', 'gemini-4-argon-high');

    expect(refreshed).toEqual([{ id: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)' }]);
  });
});
