import { expect, test } from 'bun:test';

import { resolveEditorBinary } from './editor-binary';
import { installedEditors } from './editor-launch';

test('editor detection requires each CLI without launching any editor', async () => {
  const available = new Set(['code', 'MultiplexerLinks']);

  const resolve = async (binary: string) => {
    if (!available.has(binary)) throw new Error('Not installed');

    return `/fixture-bin/${binary}`;
  };

  expect(await installedEditors({ platform: 'darwin', resolve })).toEqual([
    'system',
    'vscode',
    'neovim',
  ]);
  available.add('zed');
  expect(await installedEditors({ platform: 'linux', resolve })).toEqual(['vscode', 'zed']);
});

for (const [binary, bundle] of [
  ['code', 'Visual Studio Code.app/Contents/Resources/app/bin/code'],
  ['zed', 'Zed.app/Contents/MacOS/cli'],
  ['MultiplexerLinks', 'Multiplexer Links.app/Contents/MacOS/MultiplexerLinks'],
] as const) {
  test(`${binary} discovers a per-user app-bundled CLI without a PATH installation`, async () => {
    const expected = `/fixture-home/Applications/${bundle}`;
    const checked: string[] = [];

    expect(
      await resolveEditorBinary(binary, {
        home: '/fixture-home',
        path: '/fixture-bin',
        executable: async (path) => {
          checked.push(path);

          return path === expected;
        },
      }),
    ).toBe(expected);
    expect(checked).not.toContain(`/Applications/${bundle}`);
  });

  test(`${binary} retains the system-wide app-bundle fallback`, async () => {
    const expected = `/Applications/${bundle}`;

    expect(
      await resolveEditorBinary(binary, {
        home: '/fixture-home',
        path: '',
        executable: async (path) => path === expected,
      }),
    ).toBe(expected);
  });
}

test('explicit CLI installations take precedence and missing applications return useful guidance', async () => {
  const checked: string[] = [];

  expect(
    await resolveEditorBinary('code', {
      home: '/fixture-home',
      path: '/fixture-bin',
      executable: async (path) => {
        checked.push(path);

        return path === '/fixture-bin/code';
      },
    }),
  ).toBe('/fixture-bin/code');
  expect(checked.some((path) => path.includes('.app/'))).toBe(false);
  await expect(
    resolveEditorBinary('zed', { home: '/fixture-home', path: '', executable: async () => false }),
  ).rejects.toThrow('Install the app or its CLI');
});

test('relative PATH entries are skipped, so a project directory never supplies the editor', async () => {
  const checked: string[] = [];

  await expect(
    resolveEditorBinary('nvim', {
      home: '/fixture-home',
      path: 'bin:./node_modules/.bin::/fixture-bin',
      executable: async (path) => {
        checked.push(path);

        return !path.startsWith('/');
      },
    }),
  ).rejects.toThrow('Install the app or its CLI');
  expect(checked).toContain('/fixture-bin/nvim');
  expect(checked.every((path) => path.startsWith('/'))).toBe(true);
});
