import { expect, test } from 'bun:test';

import { reloadWith } from '@visor/testing/memory-storage.fixture';

import type * as Store from './store';

const KEY = 'visor:review:state';

const load = (state: object) =>
  reloadWith(
    { [KEY]: JSON.stringify({ state, version: 1 }) },
    (query): Promise<typeof Store> => import(`./store.ts${query}`),
  );

test('a partial state retains viewed files when it has no drafts yet', async () => {
  const { module } = await load({ viewed: ['already-viewed'] });

  expect(module.review.getState()).toEqual({ viewed: ['already-viewed'], drafts: {} });
});
