import { expect, it } from 'bun:test';

import { createModels } from '@earendil-works/pi-ai/models';

import { refuseClassifiers } from './classify';

it('says that a classifier isn’t passed on, instead of asking someone in a VM to sign in', async () => {
  const model = { api: 'system-one', provider: 'pi', id: 'sorter' };

  const result = await refuseClassifiers(createModels()).classify(
    model as never,
    { messages: [] } as never,
  );

  expect(result).toMatchObject({
    stopReason: 'error',
    errorMessage: expect.stringContaining('can’t be used from a VM'),
  });
});
