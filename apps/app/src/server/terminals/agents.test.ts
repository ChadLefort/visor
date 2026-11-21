import { expect, test } from 'bun:test';

import { createAgentLauncher } from './agents';

const launcher = (installed: string[]) =>
  createAgentLauncher({
    projects: async () => ['/work/visor'],
    folderOf: (terminal) => (terminal === 'home' ? '/Users/owner/notes' : undefined),
    find: (command) => (installed.includes(command) ? `/bin/${command}` : undefined),
    home: () => '/Users/owner',
  });

test('lists only the agents this machine has, Pi first', () => {
  expect(
    launcher(['codex', 'claude', 'pi'])
      .installed()
      .map(({ name }) => name),
  ).toEqual(['Pi', 'Claude Code', 'Codex']);
  expect(launcher(['claude']).agent('pi')).toBeUndefined();
});

test('starts home, in one of the owner’s projects, or where a shell works, and nowhere else', async () => {
  const agents = launcher([]);

  expect(await agents.folder({ kind: 'home' })).toBe('/Users/owner');
  expect(await agents.folder({ kind: 'project', path: '/work/visor' })).toBe('/work/visor');
  expect(await agents.folder({ kind: 'project', path: '/etc' })).toBeUndefined();
  expect(await agents.folder({ kind: 'here' }, 'home')).toBe('/Users/owner/notes');
});
