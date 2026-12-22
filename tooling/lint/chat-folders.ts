import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { checkoutFiles, ROOT } from '../repo';
import { importsOf, TEST_FILE } from './package-boundaries';

const CHAT = 'packages/cli-shared/src/chat/';
const CHAT_ALIAS = '@visor/cli-shared/chat/';

type FolderImports = Map<string, Map<string, string>>;

const folderOf = (path: string) =>
  path.startsWith(CHAT) ? path.slice(CHAT.length).split('/')[0] : undefined;

const targetOf = (file: string, specifier: string) =>
  specifier.startsWith('.') ? join(dirname(file), specifier) : specifier.replace(CHAT_ALIAS, CHAT);

const chatImports = (cwd: string) => {
  const folders: FolderImports = new Map();

  for (const file of checkoutFiles(cwd, [CHAT])) {
    const from = folderOf(file);

    if (!from || !/\.tsx?$/.test(file) || TEST_FILE.test(file)) continue;

    const uses = folders.get(from) ?? new Map<string, string>();

    folders.set(from, uses);

    for (const specifier of importsOf(readFileSync(join(cwd, file), 'utf8'))) {
      const to = folderOf(targetOf(file, specifier));

      if (to && to !== from && !uses.has(to)) uses.set(to, `${file} imports ${specifier}`);
    }
  }

  return folders;
};

type Path = { at: string; steps: string[]; imports: string[] };

const ringFrom = (folders: FolderImports, start: string) => {
  const paths: Path[] = [{ at: start, steps: [start], imports: [] }];
  const seen = new Set<string>();

  for (const { at, steps, imports } of paths) {
    for (const [to, line] of folders.get(at) ?? []) {
      const next = { at: to, steps: [...steps, to], imports: [...imports, line] };

      if (to === start) return next;

      if (!seen.has(to)) paths.push(next);

      seen.add(to);
    }
  }

  return undefined;
};

export const runChatFolderLint = (cwd: string = ROOT) => {
  const folders = chatImports(cwd);

  const [ring] = [...folders.keys()]
    .flatMap((folder) => ringFrom(folders, folder) ?? [])
    .toSorted((one, two) => one.steps.length - two.steps.length);

  if (!ring) return 0;

  console.error(
    [
      `Folders in ${CHAT} that import each other in a ring:`,
      `  ${ring.steps.join(' -> ')}`,
      ...ring.imports.map((line) => `    ${line}`),
      '  Move the file that points the wrong way to the folder whose job it does, or split it if it does two.',
      '  "Folders" under "Chat" in docs/internal/cli.md has the order.',
      '',
    ].join('\n'),
  );

  return 1;
};
