import { expect, test } from 'bun:test';

import { canChangeProject } from './before-worktree';

const ticket = { kind: 'coding', repository: '/work/site' } as const;

test('a coding ticket moves to another project until it has a worktree', () => {
  expect(canChangeProject(ticket)).toBe(true);
  expect(canChangeProject({ ...ticket, workspace: '/worktrees/site' })).toBe(false);
  expect(canChangeProject({ kind: 'coding' })).toBe(false);
  expect(canChangeProject({ ...ticket, kind: 'chat' })).toBe(false);
});
