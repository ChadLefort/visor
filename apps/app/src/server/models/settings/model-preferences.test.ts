import { describe, expect, test } from 'bun:test';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import type { ModelOption } from '@visor/shared/models/model-options';
import { isOffered, ProviderModelsChoiceSchema } from '@visor/shared/models/model-preferences';

import { chosenByPi, parseFavoriteInput, pickerCatalog } from './model-preferences';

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

const ids = (list: ModelOption[]) => list.map((item) => item.id);

describe('pickerCatalog', () => {
  test('offers every model by provider and name before any choice', () => {
    const catalog = pickerCatalog(models, [], {});

    expect(ids(catalog.models)).toEqual(['two', 'one', 'three']);
    expect(catalog.hidden).toEqual([]);
    expect(catalog.preferences).toEqual({ favorites: [] });
  });

  test('puts favorites first and names only the ones it offers', () => {
    const catalog = pickerCatalog(models, ['beta/three', 'unknown/kept'], {});

    expect(ids(catalog.models)).toEqual(['three', 'two', 'one']);
    expect(catalog.preferences.favorites).toEqual(['beta/three']);
  });

  test('offers only the chosen models of a narrowed provider, and keeps a hidden one starred', () => {
    const catalog = pickerCatalog(models, ['alpha/one'], { alpha: ['two'], gamma: [] });

    expect(ids(catalog.models)).toEqual(['two', 'three']);
    expect(ids(catalog.hidden)).toEqual(['one']);
    expect(catalog.preferences.favorites).toEqual(['alpha/one']);
  });

  test('keeps a narrowed provider narrowed, so a model it adds later stays hidden', () => {
    const chosen = { alpha: ['one'] };

    expect(isOffered(chosen, { provider: 'alpha', id: 'new' })).toBe(false);
    expect(isOffered(chosen, { provider: 'beta', id: 'new' })).toBe(true);
    expect(isOffered({ alpha: [] }, { provider: 'alpha', id: 'one' })).toBe(false);
    expect(isOffered({ constructor: ['x'] }, { provider: 'toString', id: 'x' })).toBe(true);
  });
});

describe('chosenByPi', () => {
  const runtime = createModels();

  runtime.setProvider(
    fauxProvider({ provider: 'alpha', models: [{ id: 'one' }, { id: 'two' }] }).provider,
  );
  runtime.setProvider(fauxProvider({ provider: 'beta', models: [{ id: 'three' }] }).provider);

  const known = runtime.getModels();

  test('makes no choice without patterns', async () => {
    expect(await chosenByPi(undefined, known)).toBeUndefined();
    expect(await chosenByPi([], known)).toBeUndefined();
  });

  test('narrows every provider to what Pi resolves: globs, provider/id and bare ids', async () => {
    expect(await chosenByPi(['alpha/*'], known)).toEqual({ alpha: ['one', 'two'], beta: [] });
    expect(await chosenByPi(['beta/three', 'two'], known)).toEqual({
      alpha: ['two'],
      beta: ['three'],
    });
    expect(await chosenByPi(['alpha/one:high'], known)).toEqual({ alpha: ['one'], beta: [] });
  });

  test('makes no choice when the patterns match nothing, as Pi then offers every model', async () => {
    expect(await chosenByPi(['missing'], known)).toBeUndefined();
  });
});

describe('input', () => {
  test.each([
    null,
    {},
    { provider: 'alpha', modelId: 'one' },
    { provider: 'alpha', modelId: 'one', favorite: 1 },
    { provider: 'alpha', modelId: 'one', favorite: true, toggle: true },
    { provider: 'alpha/other', modelId: 'one', favorite: true },
    { provider: 'alpha', modelId: 'one\n', favorite: true },
  ])('requires explicit bounded favorite changes: %j', (value) => {
    expect(() => parseFavoriteInput(value)).toThrow('explicit favorite boolean');
  });

  test.each([
    null,
    {},
    { provider: 'alpha' },
    { provider: 'alpha/beta', chosen: null },
    { provider: 'alpha', chosen: 'one' },
    { provider: 'alpha', chosen: ['one', 'one'] },
    { provider: 'alpha', chosen: [], extra: true },
    { provider: 'alpha', chosen: Array.from({ length: 4097 }, (_, index) => `model-${index}`) },
  ])('requires one provider and a bounded list of distinct ids, or null: %#', (value) => {
    expect(ProviderModelsChoiceSchema.safeParse(value).success).toBe(false);
  });

  test('accepts all of a provider, or none of it', () => {
    expect(ProviderModelsChoiceSchema.parse({ provider: 'alpha', chosen: null })).toEqual({
      provider: 'alpha',
      chosen: null,
    });
    expect(ProviderModelsChoiceSchema.parse({ provider: 'alpha', chosen: [] })).toEqual({
      provider: 'alpha',
      chosen: [],
    });
  });
});
