import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TerminalChatHarness } from '@visor/shared/terminal/terminal-chat';

import { createTerminalModelCatalog } from './models';
import type { TerminalModelCatalogOptions } from './models';

const loadModels = async (
  harness: TerminalChatHarness,
  home: string,
  options: TerminalModelCatalogOptions = {},
) => {
  const catalog = createTerminalModelCatalog(options);
  const loaded = Promise.withResolvers<void>();
  const before = catalog.peek(harness, { HOME: home }, undefined, loaded.resolve).models;

  await loaded.promise;

  return { before, after: catalog.peek(harness, { HOME: home }, undefined).models };
};

describe('context windows the catalog guesses from a model name', () => {
  const { contextWindow } = createTerminalModelCatalog();

  test('reads a 1M window for Claude from 4.6 on, and for its aliases', () => {
    expect(contextWindow('claude', 'claude-opus-5-5')).toBe(1_000_000);
    expect(contextWindow('claude', 'claude-sonnet-4-6')).toBe(1_000_000);
    expect(contextWindow('claude', 'opus')).toBe(1_000_000);
    expect(contextWindow('pi', 'anthropic/claude-haiku-5-5')).toBe(1_000_000);
  });

  test('keeps 200k for Claude 3 through 4.5 unless the model asks for 1M', () => {
    expect(contextWindow('claude', 'claude-sonnet-4-5-20250929')).toBe(200_000);
    expect(contextWindow('claude', 'claude-sonnet-4-20250514')).toBe(200_000);
    expect(contextWindow('claude', 'claude-3-5-sonnet-20241022')).toBe(200_000);
    expect(contextWindow('claude', 'claude-sonnet-4-5[1m]')).toBe(1_000_000);
  });
});

describe('models each CLI lists', () => {
  test('strips agy spinner carriage returns and parses id/label rows', async () => {
    const raw = [
      '\r⠋ Fetching available models...\r⠙ Fetching available models...\rgemini-4-neon-high             Gemini 4 Neon (High)',
      'gemini-4-neon-xhigh            Gemini 4 Neon (XHigh)',
      'claude-opus-5-5-high           Claude Opus 5.5 (High)',
      '',
    ].join('\n');

    const { after } = await loadModels('antigravity', '/tmp', { runAgyModels: async () => raw });

    expect(after).toEqual([
      { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
      { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
      { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
    ]);
  });

  test("lists unique slug/display_name entries from Codex's cache and keeps the fallback for invalid json", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-codex-models-'));
    const cachePath = join(home, '.codex', 'models_cache.json');

    try {
      await mkdir(join(home, '.codex'));
      await writeFile(
        cachePath,
        JSON.stringify({
          models: [
            { slug: 'gpt-5.4', display_name: 'GPT-5.4' },
            { slug: 'gpt-5.4', display_name: 'Duplicate' },
            { id: 'o3', name: 'o3' },
          ],
        }),
      );

      expect((await loadModels('codex', home)).after).toEqual([
        { id: 'gpt-5.4', label: 'GPT-5.4' },
        { id: 'o3', label: 'o3' },
      ]);

      await writeFile(cachePath, '{broken');

      const broken = await loadModels('codex', home);

      expect(broken.after).toEqual(broken.before);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('lists unique OpenCode provider/model rows and ignores noise lines', async () => {
    const raw = [
      'github-copilot/claude-opus-5.5',
      'github-copilot/claude-opus-5.5',
      'openai/gpt-5.4',
      'not a model line',
      '',
    ].join('\n');

    const { after } = await loadModels('opencode', '/tmp', { runOpenCodeModels: async () => raw });

    expect(after).toEqual([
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

    catalog.peek('antigravity', { HOME: '/tmp' }, undefined, listed.resolve);
    await listed.promise;

    expect(catalog.peek('antigravity', { HOME: '/tmp' }, 'claude-opus-4-6').models).toEqual([
      { id: 'claude-opus-4-6', label: 'Opus 4.6' },
      { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
    ]);
    expect(catalog.peek('antigravity', { HOME: '/tmp' }, 'Gemini 4 Neon (XHigh)')).toEqual({
      models: [{ id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' }],
      model: 'gemini-4-neon-xhigh',
    });
  });

  test('refreshes the cache in the background', async () => {
    const loaded = Promise.withResolvers<void>();

    const catalog = createTerminalModelCatalog({
      runAgyModels: async () => 'gemini-4-argon-high   Gemini 4 Argon (High)\n',
    });

    const initial = catalog.peek(
      'antigravity',
      { HOME: '/tmp' },
      'gemini-4-neon-high',
      loaded.resolve,
    );

    expect(initial.models.some((entry) => entry.id === 'gemini-4-neon-high')).toBe(true);
    expect(initial.model).toBe('gemini-4-neon-high');

    await loaded.promise;

    const refreshed = catalog.peek('antigravity', { HOME: '/tmp' }, 'Gemini 4 Argon (High)');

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

    catalog.peek('antigravity', { HOME: '/tmp' }, undefined, firstLoad.resolve);
    await firstLoad.promise;

    // oxlint-disable-next-line visor/comments -- TTLs are set in the catalog module
    // A minute on: past the failure TTL, well inside the full one.
    setSystemTime(new Date(Date.now() + 60_000));
    catalog.peek('antigravity', { HOME: '/tmp' }, undefined, secondLoad.resolve);
    await secondLoad.promise;

    expect(calls).toBe(2);
    expect(catalog.peek('antigravity', { HOME: '/tmp' }, undefined).models).toEqual([
      { id: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)' },
    ]);
  });

  test("reads a pi model's window from pi's catalog and guesses one it doesn't list", async () => {
    const loaded = Promise.withResolvers<void>();

    const catalog = createTerminalModelCatalog({
      piModels: async () => [{ id: 'fixture/aperture', label: 'Aperture', contextWindow: 123_456 }],
    });

    catalog.peek('pi', { HOME: '/tmp' }, undefined, loaded.resolve);
    await loaded.promise;

    expect(catalog.peek('pi', { HOME: '/tmp' }, 'fixture/aperture').models).toEqual([
      { id: 'fixture/aperture', label: 'Aperture' },
    ]);
    expect(catalog.contextWindow('pi', 'fixture/aperture')).toBe(123_456);
    expect(catalog.contextWindow('pi', 'anthropic/claude-haiku-5-5')).toBe(1_000_000);
  });
});
