import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readEditorPreferences, writeEditorPreferences } from './editor-preferences';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

test('editor preferences persist in a desktop-owned file, not linked settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-editor-preferences-'));

  roots.push(root);
  expect(await readEditorPreferences(root)).toEqual({ editor: 'system', hosts: [] });

  const preferences = {
    editor: 'vscode',
    hosts: [{ origin: 'https://other.example', ssh: 'my-alias' }],
  } as const;

  const value = { ...preferences, hosts: [...preferences.hosts] };

  await writeEditorPreferences(root, value);
  expect(await readEditorPreferences(root)).toEqual(value);
  expect(JSON.parse(await readFile(join(root, 'desktop-editor.json'), 'utf8'))).toEqual(value);
  expect((await stat(join(root, 'desktop-editor.json'))).mode & 0o777).toBe(0o600);
  await expect(readFile(join(root, 'settings.json'))).rejects.toThrow();
  await writeFile(join(root, 'desktop-editor.json'), JSON.stringify({ ...value, editor: 'shell' }));
  expect(await readEditorPreferences(root)).toEqual({ ...value, editor: 'system' });
  await writeFile(
    join(root, 'desktop-editor.json'),
    JSON.stringify({ ...value, hosts: [{ ...value.hosts[0], machine: 'old' }], retired: true }),
  );
  expect(await readEditorPreferences(root)).toEqual(value);
  await writeFile(join(root, 'desktop-editor.json'), '{broken');
  expect(await readEditorPreferences(root)).toEqual({ editor: 'system', hosts: [] });
});
