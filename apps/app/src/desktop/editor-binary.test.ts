import { expect, test } from 'bun:test';

import { resolveEditorBinary } from './editor-binary';
import { installedEditors } from './editor-launch';

test('editor detection requires each CLI without launching any editor', async () => {
  const available = new Set(['code']);

  const resolve = async (binary: string) => {
    if (!available.has(binary)) throw new Error('Not installed');

    return `/fixture-bin/${binary}`;
  };

  expect(await installedEditors(resolve)).toEqual(['vscode']);
  available.add('zed');
  expect(await installedEditors(resolve)).toEqual(['vscode', 'zed']);
});

test('a CLI is found on PATH and missing applications return useful guidance', async () => {
  expect(
    await resolveEditorBinary('code', {
      home: '/fixture-home',
      path: '/fixture-bin',
      executable: async (path) => path === '/fixture-bin/code',
    }),
  ).toBe('/fixture-bin/code');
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
