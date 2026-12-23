import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CodeGrepOptions, CodeSearchMode } from '@visor/shared/code/code';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createCodeRoutes } from '~/server/code/route';
import { fakeCodeIndexes } from '~/server/code/search/code-index.fixture';
import { createCodeFinders } from '~/server/code/search/finders';

export const FILES: Record<string, string> = {
  '.gitignore': 'ignored.ts\n',
  'ignored.ts': 'alpha is ignored\n',
  'src/one.ts': 'const alpha = 1;\nconst Alpha = 2;\nconst alphabet = alpha;\n',
  'src/two.ts': 'export const alpha = 3;\n',
  'src/crlf.ts': 'const alpha = 4;\r\nconst other = 5;\r\n',
  'lib/three.ts': 'name: alice\nname: bob\n',
  'lib/three.test.ts': 'alpha in a test\n',
};

const makeProject = async (files: Record<string, string>) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'pi-replace-browser-')));

  await mkdir(join(directory, 'src'));
  await mkdir(join(directory, 'lib'));
  await Promise.all(
    Object.entries({ ...FILES, ...files }).map(([path, text]) =>
      writeFile(join(directory, path), text),
    ),
  );
  Bun.spawnSync(['git', 'init', '-q'], { cwd: directory });

  return directory;
};

export const finderProject = async (files: Record<string, string> = {}) => {
  const directory = await makeProject(files);
  const finders = createCodeFinders({ open: fakeCodeIndexes().open });

  const code = {
    folders: async () => [{ path: directory, name: 'project', detail: '', terminal: 'home' }],
    tree: finders.tree,
    file: finders.read,
    head: async () => ({ unavailable: 'No Git history here' }),
    editorConfig: async () => ({}),
    save: finders.save,
    replace: finders.replace,
    search: async (
      path: string,
      query: string,
      mode: CodeSearchMode,
      options: CodeGrepOptions = {},
    ) => {
      if (mode === 'files') return { mode, ...(await finders.files(path, query, 60)) };

      if (!query.trim()) return { mode: 'grep', lines: [] };

      const pageSize = options.many ? 500 : 80;

      return {
        mode: 'grep',
        ...(await finders.grep(path, query, mode, pageSize, options)),
      };
    },
  };

  const routes = mountRoutes(
    '/api/code',
    createCodeRoutes(code as unknown as Parameters<typeof createCodeRoutes>[0], async () => []),
  );

  return {
    folder: directory,
    handleRequest: (request: Request) =>
      new URL(request.url).pathname.startsWith('/api/code/') ? routes.fetch(request) : undefined,
    onDisk: (path: string) => readFile(join(directory, path), 'utf8'),
    writeOnDisk: (path: string, text: string) => writeFile(join(directory, path), text),
    listed: async (path: string) =>
      (await finders.tree(directory)).files.some((file) => file.path === path),
    close: async () => {
      finders.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
};
