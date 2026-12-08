import { expect, test } from 'bun:test';

import { generalTicket, task as localTask } from '@visor/shared/home/dashboard.fixture';

import { taskForRemoval } from './row-removal';

test('continuing a local task as chat removes the conversation without deleting its task', () => {
  const task = { ...localTask, id: generalTicket.key };

  expect(taskForRemoval(generalTicket, [task])).toBe(task);
  expect(taskForRemoval({ ...generalTicket, kind: 'chat' }, [task])).toBeUndefined();
});
