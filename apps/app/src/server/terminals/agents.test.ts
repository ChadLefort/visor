import { expect, test } from 'bun:test';

import { createAgentLauncher } from './agents';

const launcher = (installed: string[]) =>
  createAgentLauncher({
    projects: async () => ['/work/visor'],
    folderOf: (terminal) => (terminal === 'home' ? '/Users/owner/notes' : undefined),
    find: (command) => (installed.includes(command) ? `/bin/${command}` : undefined),
    home: () => '/Users/owner',
  });

test('lists only the agents this machine has, Pi first', async () => {
  expect(
    launcher(['codex', 'claude', 'pi'])
      .installed()
      .map(({ name }) => name),
  ).toEqual(['Pi', 'Claude Code', 'Codex']);
  expect(await launcher(['claude']).launch('pi', { kind: 'home' })).toHaveProperty('error');
});

test('starts home, in one of the owner’s projects, or where a shell works, and nowhere else', async () => {
  const agents = launcher(['pi']);

  expect(await agents.launch('pi', { kind: 'home' })).toEqual({
    launch: { line: 'pi\r', folder: '/Users/owner' },
  });
  expect(await agents.launch('pi', { kind: 'project', path: '/work/visor' })).toEqual({
    launch: { line: 'pi\r', folder: '/work/visor' },
  });
  expect(await agents.launch('pi', { kind: 'project', path: '/etc' })).toHaveProperty('error');
  expect(await agents.launch('pi', { kind: 'here' }, 'home')).toEqual({
    launch: { line: 'pi\r', folder: '/Users/owner/notes' },
  });
  // A Rex pane has its own folder, which the tab takes.
  expect(await agents.launch('pi', { kind: 'here' })).toEqual({ launch: { line: 'pi\r' } });
});
