import { expect, test } from 'bun:test';

import { workspaceHost } from './managed-workspace';

test('proxy hosts use ticket keys or DNS-safe branch names', () => {
  expect(workspaceHost({ key: 'PROJ-5011' }, 'other')).toBe('proj-5011');
  expect(workspaceHost({ key: 'chat-id', linkedTicket: { key: 'PROJ-8' } }, 'other')).toBe(
    'proj-8',
  );
  expect(workspaceHost({ key: 'task-id' }, '--Feature/My_Branch--')).toBe('feature-my-branch');
  expect(workspaceHost(undefined, 'A'.repeat(62) + '-suffix')).toBe('a'.repeat(62));
  expect(workspaceHost(undefined, '---')).toBe('workspace');
  expect(workspaceHost(undefined, 'PROJ-5283-align-footer-icons')).toBe(
    'proj-5283-align-footer-icons',
  );
});
