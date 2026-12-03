import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type {
  CodeGrepOptions,
  CodeReplaceFile,
  CodeSearch,
  CodeSearchMode,
} from '@visor/shared/code/code';
import { WorkflowControlError } from '@visor/shared/responses';

import type { ProjectActions } from '~/server/chats/projects';
import { codeDirectories, codeDirectoryCheck } from '~/server/code/directories';
import type { CodeFileSave } from '~/server/code/files/files';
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

  // oxlint-disable-next-line visor/comments
  // The Code view reads only directories the dashboard already names, never an arbitrary path.
  const requireCodeDirectory = async (directory: string) => {
    if (!(await check.allowed(directory))) {
      throw new WorkflowControlError(
        'invalid-request',
        'Choose a project, repository or worktree.',
      );
    }

    return directory;
  };

  return { directories: readCodeDirectories, check, requireCodeDirectory };
};

export const createCodeView = (
  core: CodeViewDependencies,
  projects: ProjectActions,
  commits: CommitCounts,
) => {
  const { codeFinders } = core.tools;
  const { directories, check, requireCodeDirectory } = createCodeAccess(core, projects, commits);

  return {
    folders: directories,
    terminalDirectory: async (terminal: string) =>
      (await directories()).find((directory) => directory.terminal === terminal)?.path,
    forget: check.forget,
    allowed: check.allowed,
    tree: async (directory: string) => codeFinders.tree(await requireCodeDirectory(directory)),
    search: async (
      directory: string,
      query: string,
      mode: CodeSearchMode,
      options: CodeGrepOptions = {},
    ) =>
      searchCodeDirectory(codeFinders, await requireCodeDirectory(directory), query, mode, options),
    file: async (directory: string, path: string) =>
      codeFinders.read(await requireCodeDirectory(directory), path),
    image: async (directory: string, path: string) =>
      codeFinders.image(await requireCodeDirectory(directory), path),
    largeFile: async (directory: string, path: string) =>
      codeFinders.large(await requireCodeDirectory(directory), path),
    head: async (directory: string, path: string) =>
      codeFinders.head(await requireCodeDirectory(directory), path),
    editorConfig: async (directory: string, path: string) =>
      readEditorConfig(await requireCodeDirectory(directory), path),
    blame: async (directory: string, path: string, line: number) =>
      codeFinders.blame(await requireCodeDirectory(directory), path, line),
    lint: async (directory: string, path: string, text: string) =>
      codeFinders.lint(await requireCodeDirectory(directory), path, text),
    save: async (directory: string, save: CodeFileSave) =>
      codeFinders.save(await requireCodeDirectory(directory), save),
    replace: async (directory: string, files: readonly CodeReplaceFile[]) =>
      codeFinders.replace(await requireCodeDirectory(directory), files),
    create: async (directory: string, path: string) =>
      codeFinders.create(await requireCodeDirectory(directory), path),
    createDirectory: async (directory: string, path: string) =>
      codeFinders.createDirectory(await requireCodeDirectory(directory), path),
    duplicate: async (directory: string, path: string) =>
      codeFinders.duplicate(await requireCodeDirectory(directory), path),
    move: async (directory: string, from: string, to: string) =>
      codeFinders.move(await requireCodeDirectory(directory), from, to),
    trash: async (directory: string, path: string) =>
      codeFinders.trash(await requireCodeDirectory(directory), path),
    trashEmpty: async (directory: string, path: string) =>
      codeFinders.trashEmpty(await requireCodeDirectory(directory), path),
    restore: async (directory: string, path: string, name: string) =>
      codeFinders.restore(await requireCodeDirectory(directory), path, name),
    listed: async (directory: string, path: string) =>
      codeFinders.listed(await requireCodeDirectory(directory), path),
    changes: async (directory: string) =>
      codeFinders.changes(await requireCodeDirectory(directory)),
  };
};
