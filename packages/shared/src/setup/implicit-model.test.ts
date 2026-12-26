import { expect, test } from 'bun:test';

import { canRunModels, implicitModel } from './implicit-model';
import cases from './implicit-model.fixtures.json';
import type { ModelLoginStatus } from './setup';

test.each(cases)('$name', ({ current, providers, piDefault, implied, usable }) => {
  expect<object>(
    implicitModel(current, { providers, piDefault: piDefault as ModelLoginStatus['piDefault'] }),
  ).toEqual(implied);
  expect(canRunModels(providers)).toBe(usable);
});

test('nothing is implied before the sign-ins are read', () => {
  expect(implicitModel({})).toEqual({});
});
