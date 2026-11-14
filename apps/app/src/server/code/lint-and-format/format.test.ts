import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writeCodeFile } from '../files/files';
import { formatCodeText } from './format';

const folders: string[] = [];

const project = async (files: Record<string, string> = {}) => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-format-'));

  folders.push(folder);
  await mkdir(join(folder, 'src'));

  for (const [name, text] of Object.entries(files)) await writeFile(join(folder, name), text);

  return folder;
};

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const MESSY = 'const a = "x"\n';

test('follows the project’s Prettier settings', async () => {
  const folder = await project({ '.prettierrc': '{"singleQuote":true,"semi":false}\n' });

  expect(await formatCodeText(folder, 'src/a.ts', MESSY)).toBe("const a = 'x'\n");
});

test('follows bunfig.toml’s settings', async () => {
  const folder = await project({ 'bunfig.toml': '[fmt]\nsingleQuote = true\n' });

  expect(await formatCodeText(folder, 'src/a.ts', MESSY)).toBe("const a = 'x';\n");
});

test('a project with no formatter settings is left alone', async () => {
  const folder = await project();

  expect(await formatCodeText(folder, 'src/a.ts', MESSY)).toBe(MESSY);
});

test('what can’t be formatted still saves as written', async () => {
  const folder = await project({ '.prettierrc': '{}\n' });

  expect(await formatCodeText(folder, 'src/a.ts', 'const = {\n')).toBe('const = {\n');
  expect(await formatCodeText(folder, 'src/a.py', 'x=1\n')).toBe('x=1\n');
});

test('keeps a file’s line endings', async () => {
  const folder = await project({ '.prettierrc': '{}\n' });

  expect(await formatCodeText(folder, 'src/a.ts', 'const a = 1\r\nconst b = 2\r\n')).toBe(
    'const a = 1;\r\nconst b = 2;\r\n',
  );
});

test('a save only formats when it asks to, and returns what it wrote', async () => {
  const folder = await project({ '.prettierrc': '{"semi":true}\n' });

  await writeFile(join(folder, 'src/a.ts'), 'old\n');

  const plain = await writeCodeFile(folder, { path: 'src/a.ts', text: 'const a = 1\n' });

  expect(plain.text).toBe('const a = 1\n');

  const formatted = await writeCodeFile(folder, {
    path: 'src/a.ts',
    text: 'const a = 1\n',
    format: true,
  });

  expect(formatted.text).toBe('const a = 1;\n');
  expect(await Bun.file(join(folder, 'src/a.ts')).text()).toBe('const a = 1;\n');
});
