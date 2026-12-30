import { expect, test } from 'bun:test';

import { autoLaunchColors } from '~/desktop/launch-colors-schema';

import { PROBLEMS } from './problems';
import { offeredActions, setupScreen } from './screens';
import type { SetupView } from './screens';

const colors = autoLaunchColors('dark');
const htmlOf = (view: SetupView) => setupScreen(view, colors).html;
const actionsOf = (view: SetupView) => [...offeredActions(htmlOf(view))];

const distros = [
  { name: 'Ubuntu', isDefault: true, wsl: 2 },
  { name: 'Debian', isDefault: false, wsl: 2 },
  { name: 'Ubuntu-20.04', isDefault: false, wsl: 1 },
] as const;

test('only distros on WSL 2 can be chosen, the default first, and one on WSL 1 can be upgraded', () => {
  const html = htmlOf({ kind: 'choose', distros });

  expect([...html.matchAll(/value="([^"]+)"( checked)?/g)].map(([found]) => found)).toEqual([
    'value="Ubuntu" checked',
    'value="Debian"',
  ]);
  expect(html).toContain('data-action="upgrade" data-distro="Ubuntu-20.04"');
  expect(actionsOf({ kind: 'choose', distros, upgrading: 'Ubuntu-20.04' })).not.toContain(
    'upgrade',
  );
});

test('what WSL or a person typed is shown as text', () => {
  const name = '<img src=x onerror=alert(1)>"';

  for (const view of [
    { kind: 'choose', distros: [{ name, isDefault: true, wsl: 2 }] },
    { kind: 'choose', distros: [{ name, isDefault: true, wsl: 1 }] },
    { kind: 'setting-up', distro: name, step: { kind: 'starting' } },
    { kind: 'make-user', distro: name, name, otherDistros: false },
    { kind: 'another-visor', address: name, error: name },
    { kind: 'network', distro: name, restartsWsl: true, error: name },
    { kind: 'problem', code: 'distro-failed', distro: name, detail: name, otherDistros: true },
  ] satisfies SetupView[]) {
    expect(htmlOf(view)).not.toContain('<img');
    expect(htmlOf(view)).not.toContain('alert(1)&gt;""');
  }
});

test('a busy screen takes no second press', () => {
  expect(actionsOf({ kind: 'needs-wsl' })).toEqual(['another-visor', 'install-wsl']);
  expect(actionsOf({ kind: 'needs-wsl', busy: true })).toEqual([]);
  expect(
    actionsOf({
      kind: 'problem',
      code: 'download-failed',
      distro: 'Ubuntu',
      otherDistros: true,
      busy: true,
    }),
  ).toEqual([]);
});

test('connecting to the network can be cancelled until WSL restarts', () => {
  const at = (doing: 'firewall' | 'avahi' | 'wsl' | 'port') =>
    actionsOf({ kind: 'network', distro: 'Ubuntu', restartsWsl: true, doing });

  expect(at('avahi')).toEqual(['cancel']);
  expect([at('firewall'), at('wsl'), at('port')]).toEqual([[], [], []]);
});

test('every problem has a way forward and a way out', () => {
  for (const code of Object.keys(PROBLEMS) as (keyof typeof PROBLEMS)[]) {
    const view = { kind: 'problem', code, distro: 'Ubuntu' } as const;

    expect(actionsOf({ ...view, otherDistros: true })).toHaveLength(2);
    expect(actionsOf({ ...view, otherDistros: true })).toContain('choose-distro');
    expect(actionsOf({ ...view, otherDistros: false })).toContain('another-visor');
  }
});

test('download progress changes without the screen being drawn again', () => {
  const at = (progress: number) =>
    setupScreen(
      { kind: 'setting-up', distro: 'Ubuntu', step: { kind: 'installing', progress } },
      colors,
    );

  expect(at(0.1).html).toBe(at(0.9).html);
  expect(at(0.9).progress).toBe('90%');
});
