import { expect, test } from 'bun:test';

import { implicitModel } from './implicit-model';
import cases from './implicit-model.fixtures.json';
import type { ModelLoginStatus } from './setup';

test.each(cases)('$name', ({ current, providers, piDefault, implied }) => {
  expect<object>(
    implicitModel(current, { providers, piDefault: piDefault as ModelLoginStatus['piDefault'] }),
  ).toEqual(implied);
});

test('nothing is implied before the sign-ins are read', () => {
  expect(implicitModel({})).toEqual({});
});
