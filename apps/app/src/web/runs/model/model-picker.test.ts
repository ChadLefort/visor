import { expect, it } from 'bun:test';

import type { ModelOption } from '@visor/shared/models/model-options';

import { favoriteKey, filterModels } from './model-picker';

const models: ModelOption[] = [
  {
    provider: 'z-provider',
    id: 'reasoning-v2',
    name: 'Reasoning',
    thinkingLevels: ['high'],
    contextWindow: 200_000,
  },
  {
    provider: 'a-provider',
    id: 'fast-v1',
    name: 'Fast',
    thinkingLevels: ['off'],
    contextWindow: 100_000,
  },
  {
    provider: 'a-provider',
    id: 'reasoning-v1',
    name: 'Reasoning',
    thinkingLevels: ['off', 'high'],
    contextWindow: 100_000,
  },
];

it('searches only supplied Visor-filtered models by name, exact ID fragments and provider with favorites first', () => {
  expect(filterModels(models, ['z-provider/reasoning-v2'], '').map(favoriteKey)).toEqual([
    'z-provider/reasoning-v2',
    'a-provider/fast-v1',
    'a-provider/reasoning-v1',
  ]);
  expect(filterModels(models, [], 'REASONING a-provider').map(favoriteKey)).toEqual([
    'a-provider/reasoning-v1',
  ]);
  expect(filterModels(models, [], 'v2').map(favoriteKey)).toEqual(['z-provider/reasoning-v2']);
  expect(filterModels(models, [], 'missing')).toEqual([]);
  expect(
    filterModels(models, ['z-provider/reasoning-v2'], '', { favoritesOnly: true }).map(favoriteKey),
  ).toEqual(['z-provider/reasoning-v2']);
  expect(
    filterModels(models, ['z-provider/reasoning-v2'], '', {
      provider: 'a-provider',
      favoritesOnly: true,
    }),
  ).toEqual([]);
  expect(
    filterModels(models, [], 'reasoning', { provider: 'a-provider' }).map(favoriteKey),
  ).toEqual(['a-provider/reasoning-v1']);
  expect(filterModels([], ['z-provider/reasoning-v2'], '')).toEqual([]);
});
