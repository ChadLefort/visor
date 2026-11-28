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
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'pi-replace-browser-')));

  await mkdir(join(folder, 'src'));
  await mkdir(join(folder, 'lib'));
  await Promise.all(
    Object.entries({ ...FILES, ...files }).map(([path, text]) =>
      writeFile(join(folder, path), text),
    ),
  );
  Bun.spawnSync(['git', 'init', '-q'], { cwd: folder });

  return folder;
};

/**
 * A real folder of `FILES` and any others, behind the real route and FFF's index, with only the
 * dashboard's list of folders and FFF's watcher faked.
 */
export const finderProject = async (files: Record<string, string> = {}) => {
  const folder = await makeProject(files);
  const finders = createCodeFinders({ open: fakeCodeIndexes().open });

  const code = {
    folders: async () => [{ path: folder, name: 'project', detail: '', terminal: 'home' }],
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
    createCodeRoutes(code as unknown as Parameters<typeof createCodeRoutes>[0]),
  );

  return {
    folder,
    handleRequest: (request: Request) =>
      new URL(request.url).pathname.startsWith('/api/code/') ? routes.fetch(request) : undefined,
    onDisk: (path: string) => readFile(join(folder, path), 'utf8'),
    writeOnDisk: (path: string, text: string) => writeFile(join(folder, path), text),
    /** Whether the folder's file list has this file yet. */
    listed: async (path: string) =>
      (await finders.tree(folder)).files.some((file) => file.path === path),
    close: async () => {
      finders.close();
      await rm(folder, { recursive: true, force: true });
    },
  };
};
