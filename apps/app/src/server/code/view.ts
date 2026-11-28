import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type {
  CodeGrepOptions,
  CodeReplaceFile,
  CodeSearch,
  CodeSearchMode,
} from '@visor/shared/code/code';
import { WorkflowControlError } from '@visor/shared/responses';

import { type ProjectActions } from '~/server/chats/projects';
import type { CodeFileSave } from '~/server/code/files/files';
import { codeFolderCheck, codeFolders } from '~/server/code/folders';
import { readEditorConfig } from '~/server/code/lint-and-format/editorconfig';
import { createCodeFinders } from '~/server/code/search/finders';
import { readBoardItems } from '~/server/conversations/board-items';
import { type CommitCounts } from '~/server/runtime/commits';

const searchCodeFolder = async (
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

/** How long the Code view trusts its list of folders for what no commit announces. */
const CODE_FOLDERS_MS = 2_000;

const createCodeAccess = (
  core: CodeViewDependencies,
  projects: ProjectActions,
  commits: CommitCounts,
) => {
  const readCodeFolders = async () => {
    const items = await readBoardItems(core.harness, core.root);

    return codeFolders(items, await projects.readProjects());
  };

  const check = codeFolderCheck(
    async () => (await readCodeFolders()).map((folder) => folder.path),
    () => commits.settled,
    CODE_FOLDERS_MS,
  );

  // The Code view reads only folders the dashboard already names, never an arbitrary path.
  const requireCodeFolder = async (folder: string) => {
    if (!(await check.allowed(folder)))
      throw new WorkflowControlError(
        'invalid-request',
        'Choose a project, repository or worktree.',
      );

    return folder;
  };

  return { folders: readCodeFolders, check, requireCodeFolder };
};

export const createCodeView = (
  core: CodeViewDependencies,
  projects: ProjectActions,
  commits: CommitCounts,
) => {
  const { codeFinders } = core.tools;
  const { folders, check, requireCodeFolder } = createCodeAccess(core, projects, commits);

  return {
    folders,
    /** The folder a Code terminal opens in, while Code still lists it. */
    terminalFolder: async (terminal: string) =>
      (await folders()).find((folder) => folder.terminal === terminal)?.path,
    /** Reads the folders again on the next check, as after Settings changes. */
    forget: check.forget,
    /** Whether the Code view may still read a folder, asked of every language server message. */
    allowed: check.allowed,
    tree: async (folder: string) => codeFinders.tree(await requireCodeFolder(folder)),
    search: async (
      folder: string,
      query: string,
      mode: CodeSearchMode,
      options: CodeGrepOptions = {},
    ) => searchCodeFolder(codeFinders, await requireCodeFolder(folder), query, mode, options),
    file: async (folder: string, path: string) =>
      codeFinders.read(await requireCodeFolder(folder), path),
    image: async (folder: string, path: string) =>
      codeFinders.image(await requireCodeFolder(folder), path),
    largeFile: async (folder: string, path: string) =>
      codeFinders.large(await requireCodeFolder(folder), path),
    head: async (folder: string, path: string) =>
      codeFinders.head(await requireCodeFolder(folder), path),
    editorConfig: async (folder: string, path: string) =>
      readEditorConfig(await requireCodeFolder(folder), path),
    blame: async (folder: string, path: string, line: number) =>
      codeFinders.blame(await requireCodeFolder(folder), path, line),
    lint: async (folder: string, path: string, text: string) =>
      codeFinders.lint(await requireCodeFolder(folder), path, text),
    save: async (folder: string, save: CodeFileSave) =>
      codeFinders.save(await requireCodeFolder(folder), save),
    replace: async (folder: string, files: readonly CodeReplaceFile[]) =>
      codeFinders.replace(await requireCodeFolder(folder), files),
    create: async (folder: string, path: string) =>
      codeFinders.create(await requireCodeFolder(folder), path),
    createFolder: async (folder: string, path: string) =>
      codeFinders.createFolder(await requireCodeFolder(folder), path),
    duplicate: async (folder: string, path: string) =>
      codeFinders.duplicate(await requireCodeFolder(folder), path),
    move: async (folder: string, from: string, to: string) =>
      codeFinders.move(await requireCodeFolder(folder), from, to),
    trash: async (folder: string, path: string) =>
      codeFinders.trash(await requireCodeFolder(folder), path),
    trashEmpty: async (folder: string, path: string) =>
      codeFinders.trashEmpty(await requireCodeFolder(folder), path),
    restore: async (folder: string, path: string, name: string) =>
      codeFinders.restore(await requireCodeFolder(folder), path, name),
    listed: async (folder: string, path: string) =>
      codeFinders.listed(await requireCodeFolder(folder), path),
    changes: async (folder: string) => codeFinders.changes(await requireCodeFolder(folder)),
  };
};
