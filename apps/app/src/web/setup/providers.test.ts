import { expect, test } from 'bun:test';

import type { ModelLoginStatus } from '@visor/shared/setup/setup';

import cases from './implicit-model.fixtures.json';
import { implicitModel } from './providers';

test.each(cases)('$name', ({ current, providers, piDefault, implied }) => {
  expect<object>(
    implicitModel(current, { providers, piDefault: piDefault as ModelLoginStatus['piDefault'] }),
  ).toEqual(implied);
});

test('nothing is implied before the sign-ins are read', () => {
  expect(implicitModel({})).toEqual({});
});
