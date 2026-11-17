import { expect, test } from 'bun:test';

import { instanceStatus } from './instances';

test('an instance can take the work while it answers and has the repository or can clone it', () => {
  const answering = { online: true, canClone: false } as const;

  expect(instanceStatus({ ...answering, repository: 'has' })).toEqual({
    status: 'Has the repository',
    pickable: true,
  });
  expect(instanceStatus({ ...answering, repository: 'missing', canClone: true })).toEqual({
    status: 'Will clone it',
    pickable: true,
  });
  expect(instanceStatus({ ...answering, repository: 'missing' })).toEqual({
    status: "Doesn't have the repository",
    pickable: false,
  });
  expect(instanceStatus({ ...answering, repository: 'unknown' })).toEqual({
    status: "Can't tell",
    pickable: true,
  });
  // One away can't take anything, whatever it last said.
  expect(instanceStatus({ online: false, repository: 'has', canClone: true })).toEqual({
    status: "Doesn't answer",
    pickable: false,
  });
});
