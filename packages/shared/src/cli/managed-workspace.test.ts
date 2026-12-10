import { expect, test } from 'bun:test';

import { branchHost, ticketHost } from './managed-workspace';

test("an item's ticket key names its worktree", () => {
  expect(ticketHost({ key: 'PROJ-5011' })).toBe('proj-5011');
  expect(ticketHost({ key: 'chat-id', linkedTicket: { key: 'PROJ-8' } })).toBe('proj-8');
  expect(ticketHost({ key: 'task-id' })).toBeUndefined();
  expect(ticketHost(undefined)).toBeUndefined();
});

test('a branch names its worktree by the ticket key it starts with, else as a DNS label', () => {
  expect(branchHost('PROJ-5283-align-footer-icons')).toBe('proj-5283');
  expect(branchHost('PROJ-5283')).toBe('proj-5283');
  expect(branchHost('XPROJ-5283x-thing')).toBe('xproj-5283x-thing');
  expect(branchHost('--Feature/My_Branch--')).toBe('feature-my-branch');
  expect(branchHost('A'.repeat(62) + '-suffix')).toBe('a'.repeat(62));
  expect(branchHost('---')).toBe('workspace');
});
