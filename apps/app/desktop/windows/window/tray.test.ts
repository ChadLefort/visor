import { expect, test } from 'bun:test';

import { trayMenu } from './tray';
import type { TrayState } from './tray';

const linesOf = (state: TrayState) =>
  trayMenu(state).map((item) => (item.type === 'normal' ? item.label : '-'));

test('the tray says where Visor runs and how many agents work, when that is known', () => {
  const wsl = { kind: 'wsl', distro: 'Ubuntu' } as const;

  expect(linesOf({ ...wsl, working: 2 })).toEqual([
    'Visor is running in Ubuntu',
    '2 agents working',
    '-',
    'Open Visor',
    'Switch distro',
    'Stop Visor and its agents',
  ]);
  expect(linesOf({ ...wsl, working: 1 })).toContain('1 agent working');
  expect(linesOf({ ...wsl, working: 0 })).toContain('No agents working');
  expect(linesOf(wsl)[1]).toBe('-');
});

test('a Visor on another computer can be left but not stopped', () => {
  const lines = linesOf({ kind: 'visor', url: 'https://studio:3142' });

  expect(lines[0]).toBe('Connected to studio:3142');
  expect(lines.at(-1)).toBe('Quit Visor');
  expect(lines).not.toContain('Stop Visor and its agents');
});
