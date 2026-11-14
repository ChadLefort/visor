import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ModelOption } from '@visor/shared/types';

import {
  parseFavoriteInput,
  pickerCatalog,
  pickerPreferencesFromSettings,
  readFavoriteOverrides,
  readPiPickerPreferences,
} from './model-preferences';

const directories: string[] = [];

afterEach(async () => {
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true });
});

const fixture = async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-picker-'));

  directories.push(home);

  const agentDir = join(home, 'agent');

  await mkdir(join(agentDir, 'extensions/model-switcher'), { recursive: true });
  await mkdir(join(home, '.pi/agent'), { recursive: true });

  return { home, agentDir, env: {} };
};

const model = (provider: string, id: string, name = id): ModelOption => ({
  provider,
  id,
  name,
  contextWindow: 1000,
  thinkingLevels: ['off'],
});

const models = [
  model('alpha', 'one', 'Zebra'),
  model('alpha', 'two', 'Alpha'),
  model('beta', 'three'),
];

const homeProfileTests = () => {
  test('uses the home profile file, ignores project overrides, and defaults invalid profiles to personal', async () => {
    const options = await fixture();
    const profilePath = join(options.home, '.pi/agent/profile-settings.json');

    await writeFile(profilePath, JSON.stringify({ activeProfile: 'work' }));
    await writeFile(
      join(options.agentDir, 'settings.json'),
      JSON.stringify({
        enabledModels: ['nothing'],
        modelSwitcher: { includeModels: { alpha: [] } },
      }),
    );
    await writeFile(
      join(options.home, '.pi/settings.json'),
      JSON.stringify({ modelSwitcher: { includeModels: { alpha: ['one'] } } }),
    );

    const preferences = readPiPickerPreferences({ ...options, env: { VISOR_PROFILE: 'invalid' } });

    expect(preferences.profile).toBe('work');
    expect(pickerCatalog(models, preferences, []).models.map((item) => item.id)).toEqual(['three']);
    await writeFile(profilePath, '{broken');
    expect(readPiPickerPreferences(options).profile).toBe('personal');
    await writeFile(profilePath, JSON.stringify({ activeProfile: 'unsupported' }));
    expect(readPiPickerPreferences(options).profile).toBe('personal');
  });

  test('missing files mean unrestricted choices, never a different invented model', async () => {
    const preferences = readPiPickerPreferences(await fixture());

    expect(preferences).toEqual({
      profile: 'personal',
      includeModels: {},
      favorites: [],
      filter: 'unrestricted',
    });
    expect(pickerCatalog(models, preferences, []).models.map((item) => item.id)).toEqual([
      'two',
      'one',
      'three',
    ]);
  });
};

const explicitFilterTests = () => {
  test.each([
    { alpha: ['missing'], beta: [] },
    { alpha: [], beta: [] },
  ])('leaves empty and no-match exact-ID filters empty: %j', (includeModels) => {
    const preferences = pickerPreferencesFromSettings({ includeModels });
    const catalog = pickerCatalog(models, preferences, []);

    expect(catalog.models).toEqual([]);
    expect(catalog.preferences.filter).toBe('pi-model-switcher');
  });

  test('does not implement globs or apply enabledModels and does not restrict omitted providers', () => {
    const preferences = pickerPreferencesFromSettings({ includeModels: { alpha: ['*'] } });

    expect(pickerCatalog(models, preferences, []).models.map((item) => item.id)).toEqual(['three']);
    expect(pickerCatalog([model('constructor', 'one')], preferences, []).models).toHaveLength(1);
  });

  test.each(
    [
      null,
      [],
      { includeModels: [] },
      { includeModels: { alpha: 'one' } },
      { includeModels: { alpha: [123] } },
      { includeModels: { alpha: ['x'.repeat(201)] } },
      { includeModels: { alpha: Array(257).fill('one') } },
      {
        includeModels: Object.fromEntries(
          Array.from({ length: 101 }, (_, index) => [`provider-${index}`, []]),
        ),
      },
    ].map((value) => ({ value })),
  )(
    'rejects malformed or excessive explicit filters instead of broadening choices: %#',
    ({ value }) => {
      expect(() => pickerPreferencesFromSettings(value)).toThrow(
        'Pi model picker preferences are unavailable',
      );
    },
  );
};

const favoriteFileTests = () => {
  test('bounds file reads and treats malformed settings as unavailable, not unrestricted', async () => {
    const options = await fixture();

    for (const value of ['{bad', 'null', 'x'.repeat(262145)]) {
      await writeFile(join(options.agentDir, 'settings.json'), value);
      expect(() => readPiPickerPreferences(options)).toThrow(
        'Pi model picker preferences are unavailable',
      );
    }

    await writeFile(join(options.agentDir, 'settings.json'), '{}');

    for (const value of [
      '{bad',
      '{}',
      JSON.stringify(Array(2049).fill('alpha/one')),
      'x'.repeat(262145),
    ]) {
      await writeFile(
        join(options.agentDir, 'extensions/model-switcher/favorites.personal.json'),
        value,
      );
      expect(readPiPickerPreferences(options).favorites).toEqual([]);
    }
  });

  test('merges explicit overrides, sorts favorites first, and returns only visible canonical references', () => {
    const preferences = {
      ...pickerPreferencesFromSettings(undefined),
      favorites: ['alpha/one', 'unknown/retained'],
    };

    const catalog = pickerCatalog(models, preferences, [
      { key: 'alpha/one', favorite: false },
      { key: 'beta/three', favorite: true },
    ]);

    expect(catalog.models.map((item) => item.id)).toEqual(['three', 'two', 'one']);
    expect(catalog.preferences.favorites).toEqual(['beta/three']);
    expect(
      pickerCatalog([...models, models[2]], preferences, [{ key: 'beta/three', favorite: true }])
        .preferences.favorites,
    ).toEqual(['alpha/one', 'beta/three']);
    expect(preferences.favorites).toEqual(['alpha/one', 'unknown/retained']);
  });
};

const favoriteInputTests = () => {
  test.each([
    null,
    {},
    { provider: 'alpha', modelId: 'one' },
    { provider: 'alpha', modelId: 'one', favorite: 1 },
    { provider: 'alpha', modelId: 'one', favorite: true, toggle: true },
    { provider: 'alpha/other', modelId: 'one', favorite: true },
    { provider: 'alpha', modelId: 'one\n', favorite: true },
  ])('requires explicit bounded favorite mutations: %j', (value) => {
    expect(() => parseFavoriteInput(value)).toThrow('explicit favorite boolean');
  });

  test('validates stored override rows and accepts idempotent explicit states', () => {
    expect(parseFavoriteInput({ provider: 'alpha', modelId: 'one', favorite: false })).toEqual({
      provider: 'alpha',
      modelId: 'one',
      favorite: false,
    });
    expect(readFavoriteOverrides([{ key: 'unknown/model', favorite: false }])).toEqual([
      { key: 'unknown/model', favorite: false },
    ]);

    for (const value of [
      null,
      [{ key: 'bad', favorite: true }],
      [{ key: 'alpha/one', favorite: 'true' }],
      Array(2049).fill({ key: 'alpha/one', favorite: true }),
    ])
      expect(() => readFavoriteOverrides(value)).toThrow();
  });
};

test('shows providers the usage CLI tracks, or every model when none of them have any', () => {
  const preferences = pickerPreferencesFromSettings(undefined);

  const mixed = [
    model('anthropic', 'claude'),
    model('openai-codex', 'gpt'),
    model('github-copilot', 'copilot'),
    model('openrouter', 'other'),
    model('google', 'gemini'),
  ];

  expect(pickerCatalog(mixed, preferences, []).models.map((item) => item.provider)).toEqual([
    'anthropic',
    'github-copilot',
    'openai-codex',
  ]);
  expect(pickerCatalog(models, preferences, []).models).toHaveLength(3);

  // Providers chosen in Pi's scoped models, and starred models, stay too.
  const chosen = pickerPreferencesFromSettings({ includeModels: { google: ['gemini'] } });

  expect(
    pickerCatalog(mixed, chosen, [{ key: 'openrouter/other', favorite: true }]).models.map(
      (item) => item.provider,
    ),
  ).toContain('google');
  expect(
    pickerCatalog(mixed, preferences, [{ key: 'openrouter/other', favorite: true }]).models.map(
      (item) => item.provider,
    ),
  ).toContain('openrouter');
});

describe('read-only custom Pi picker contract', () => {
  test('reads only bounded global data, resolves profile precedence, and preserves unknown favorites privately', async () => {
    const options = await fixture();
    const profile = join(options.home, 'profile.json');

    await writeFile(profile, JSON.stringify({ activeProfile: 'personal' }));
    await writeFile(
      join(options.agentDir, 'settings.json'),
      JSON.stringify({
        modelSwitcher: { includeModels: { alpha: ['one'] } },
        enabledModels: ['beta/*'],
      }),
    );

    const favoritesPath = join(options.agentDir, 'extensions/model-switcher/favorites.work.json');
    const original = JSON.stringify(['alpha/one', 'unknown/stored/model', 'alpha/one', 123]);

    await writeFile(favoritesPath, original);

    const preferences = readPiPickerPreferences({
      ...options,
      env: { VISOR_PROFILE: ' work ', VISOR_PROFILE_SETTINGS_PATH: profile },
    });

    expect(preferences.profile).toBe('work');
    expect(preferences.favorites).toEqual(['alpha/one', 'unknown/stored/model']);
    expect(pickerCatalog(models, preferences, []).preferences.favorites).toEqual(['alpha/one']);
    expect(pickerCatalog(models, preferences, []).models.map((item) => item.id)).toEqual([
      'one',
      'three',
    ]);
    expect(await readFile(favoritesPath, 'utf8')).toBe(original);
    expect(
      readPiPickerPreferences({ ...options, env: { VISOR_PROFILE_SETTINGS_PATH: profile } })
        .profile,
    ).toBe('personal');
  });

  homeProfileTests();
  explicitFilterTests();
  favoriteFileTests();
  favoriteInputTests();
});
