import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { CodeGrepOptions, CodeSearch, CodeSearchMode } from '@visor/shared/code/code';
import { RequestError } from '@visor/shared/responses';

import type { ProjectActions } from '~/server/chats/projects';
import { codeDirectories, codeDirectoryCheck } from '~/server/code/directories';
import { readEditorConfig } from '~/server/code/lint-and-format/editorconfig';
import type { createCodeFinders } from '~/server/code/search/finders';
import { readBoardItems } from '~/server/conversations/board-items';
import type { CommitCounts } from '~/server/runtime/commits';

const searchCodeDirectory = async (
  codeFinders: ReturnType<typeof createCodeFinders>,
  path: string,
  query: string,
  mode: CodeSearchMode,
  options: CodeGrepOptions,
): Promise<CodeSearch> => {
  if (mode === 'files') return { mode, ...(await codeFinders.files(path, query, 60)) };

  if (!query.trim()) return { mode: 'grep', lines: [] };

  const pageSize = options.many ? 500 : 80;

  return { mode: 'grep', ...(await codeFinders.grep(path, query, mode, pageSize, options)) };
};

type CodeViewDependencies = {
  harness: Harness;
  root: Conversation;
  tools: { codeFinders: ReturnType<typeof createCodeFinders> };
};

const CODE_DIRECTORIES_MS = 2000;

const createCodeAccess = (
  core: CodeViewDependencies,
  projects: ProjectActions,
  commits: CommitCounts,
) => {
  const readCodeDirectories = async () => {
    const items = await readBoardItems(core.harness, core.root);

    return codeDirectories(items, await projects.readProjects());
  };

  const check = codeDirectoryCheck(
    async () => (await readCodeDirectories()).map((directory) => directory.path),
    () => commits.settled,
    CODE_DIRECTORIES_MS,
  );

  const requireCodeDirectory = async (directory: string) => {
    if (!(await check.allowed(directory))) {
      throw new RequestError('invalid-request', 'Choose a project, repository or worktree.');
    }

    return directory;
  };

  const checked =
    <A extends unknown[], R>(operation: (directory: string, ...args: A) => Promise<R>) =>
    async (directory: string, ...args: A) =>
      operation(await requireCodeDirectory(directory), ...args);

  return { directories: readCodeDirectories, check, checked };
};

export const createCodeView = (
  core: CodeViewDependencies,
  projects: ProjectActions,
  commits: CommitCounts,
) => {
  const { codeFinders } = core.tools;
  const { directories, check, checked } = createCodeAccess(core, projects, commits);

  return {
    folders: directories,
    terminalDirectory: async (terminal: string) =>
      (await directories()).find((directory) => directory.terminal === terminal)?.path,
    forget: check.forget,
    allowed: check.allowed,
    tree: checked(codeFinders.tree),
    search: checked(
      (path: string, query: string, mode: CodeSearchMode, options: CodeGrepOptions = {}) =>
        searchCodeDirectory(codeFinders, path, query, mode, options),
    ),
    file: checked(codeFinders.read),
    image: checked(codeFinders.image),
    largeFile: checked(codeFinders.large),
    head: checked(codeFinders.head),
    editorConfig: checked(readEditorConfig),
    blame: checked(codeFinders.blame),
    lint: checked(codeFinders.lint),
    save: checked(codeFinders.save),
    replace: checked(codeFinders.replace),
    create: checked(codeFinders.create),
    createDirectory: checked(codeFinders.createDirectory),
    duplicate: checked(codeFinders.duplicate),
    move: checked(codeFinders.move),
    trash: checked(codeFinders.trash),
    trashEmpty: checked(codeFinders.trashEmpty),
    restore: checked(codeFinders.restore),
    listed: checked(codeFinders.listed),
    changes: checked(codeFinders.changes),
  };
};
