import { expect, test } from 'bun:test';

import { canChangeProject, canChangeRuntime } from './before-worktree';

const ticket = { kind: 'coding', repository: '/work/site' } as const;

test('a coding ticket moves to another project until it has a worktree', () => {
  expect(canChangeProject(ticket)).toBe(true);
  expect(canChangeProject({ ...ticket, workspace: '/worktrees/site' })).toBe(false);
  expect(canChangeProject({ kind: 'coding' })).toBe(false);
  expect(canChangeProject({ ...ticket, kind: 'chat' })).toBe(false);
});

test('a chat picks where it runs until it has a worktree, and a ticket never does', () => {
  expect(canChangeRuntime({ kind: 'chat' })).toBe(true);
  expect(canChangeRuntime({ kind: 'chat', workspace: '/worktrees/site' })).toBe(false);
  expect(canChangeRuntime({ kind: 'chat', starting: { message: 'Hi' } })).toBe(false);
  expect(canChangeRuntime(ticket)).toBe(false);
});
