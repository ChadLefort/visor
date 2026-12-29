import { expect, test } from 'bun:test';

import { canCarryOnHere, canChangeProject } from './before-worktree';

const ticket = { kind: 'coding', repository: '/work/site' } as const;

test('a coding ticket moves to another project until it has a worktree', () => {
  expect(canChangeProject(ticket)).toBe(true);
  expect(canChangeProject({ ...ticket, workspace: '/worktrees/site' })).toBe(false);
  expect(canChangeProject({ kind: 'coding' })).toBe(false);
  expect(canChangeProject({ ...ticket, kind: 'chat' })).toBe(false);
});

test('only work whose agent ran here for an old VM can carry on here', () => {
  const old = { ...ticket, workspaceRuntime: 'vm', workspace: '/worktrees/site' } as const;

  expect(canCarryOnHere(old)).toBe(true);
  expect(canCarryOnHere({ ...old, workspaceRuntime: 'host' })).toBe(false);
  expect(canCarryOnHere({ ...old, workspace: '/in-vm/work/site' })).toBe(false);
  expect(canCarryOnHere({ ...old, starting: { message: 'Hi' } })).toBe(false);
  expect(canCarryOnHere({ workspaceRuntime: 'vm' })).toBe(false);
});
