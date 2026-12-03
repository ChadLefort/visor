import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import {
  CodeBlameSchema,
  CodeCopySchema,
  CodeDirectoriesSchema,
  CodeDoneSchema,
  CodeEditorConfigSchema,
  CodeFileSchema,
  CodeHeadSchema,
  CodeLintReportSchema,
  CodeReplaceResultsSchema,
  CodeSearchSchema,
  CodeTextFileSchema,
  CodeTreeSchema,
} from '@visor/shared/code/code';
import type {
  CodeFileSaveRequest,
  CodeGrepOptions,
  CodeReplaceFile,
  CodeSearchMode,
} from '@visor/shared/code/code';
import { editorApiPath } from '@visor/shared/code/paths';
import { post, request } from '@visor/ui/api';
import { currentSyntaxTheme } from '@visor/ui/themes/syntax';

const params = (values: Record<string, string>) => new URLSearchParams(values).toString();

export const codeKeys = {
  folders: ['code', 'folders'],
  tree: (directory: string) => ['code', 'tree', directory],
  /** The tree as the tabs look at it, apart so their look doesn't refresh the tree. */
  tabs: (directory: string) => ['code', 'tree', directory, 'tabs'],
  files: (directory: string) => ['code', 'file', directory],
  searches: (directory: string) => ['code', 'search', directory],
  calls: (directory: string) => ['code', 'calls', directory],
  symbols: (directory: string) => ['code', 'symbols', directory],
} as const;

export const codeDirectoriesOptions = queryOptions({
  queryKey: codeKeys.folders,
  queryFn: ({ signal }) => request(editorApiPath('folders'), CodeDirectoriesSchema, { signal }),
  staleTime: 30_000,
});

export const codeTreeOptions = (directory: string) =>
  queryOptions({
    queryKey: codeKeys.tree(directory),
    queryFn: ({ signal }) =>
      request(`${editorApiPath('tree')}?${params({ folder: directory })}`, CodeTreeSchema, {
        signal,
      }),
    retry: false,
  });

export const codeTabsTreeOptions = (directory: string) =>
  queryOptions({ ...codeTreeOptions(directory), queryKey: codeKeys.tabs(directory) });

const grepParams = ({ matchCase, wholeWord, paths, many }: CodeGrepOptions) => ({
  ...(matchCase ? { case: '1' } : {}),
  ...(wholeWord ? { word: '1' } : {}),
  ...(many ? { many: '1' } : {}),
  ...(paths ? { paths } : {}),
});

export const codeSearchOptions = (
  directory: string,
  mode: CodeSearchMode,
  q: string,
  options: CodeGrepOptions = {},
) =>
  queryOptions({
    queryKey: [...codeKeys.searches(directory), mode, q, options],
    queryFn: ({ signal }) =>
      request(
        `${editorApiPath('search')}?${params({ folder: directory, mode, q, ...grepParams(options) })}`,
        CodeSearchSchema,
        {
          signal,
        },
      ),
    // oxlint-disable-next-line visor/comments
    // Another directory's results would open the same path in this one.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === directory ? previous : undefined,
    staleTime: 5000,
    retry: false,
  });

const readCodeFile = (directory: string, path: string, signal: AbortSignal, theme?: SyntaxTheme) =>
  request(
    `${editorApiPath('file')}?${params({ folder: directory, path, ...(theme ? { theme } : {}) })}`,
    CodeFileSchema,
    { signal },
  );

/** A file as a background read takes it, without colors, which would only cost the server time. */
export const codeFileOptions = (directory: string, path: string) =>
  queryOptions({
    queryKey: [...codeKeys.files(directory), path],
    queryFn: ({ signal }) => readCodeFile(directory, path, signal),
    placeholderData: keepPreviousData,
    staleTime: 5000,
    retry: false,
  });

/**
 * A file as it's shown. Its first read asks for its colors in this device's theme, for the editor to
 * open in. Later reads, like the one after a save, change nothing on screen, since the open editor
 * only takes colors as it opens. The theme stays out of the key, which saves and reloads write to,
 * so colors are checked against it as they're used.
 */
export const shownCodeFileOptions = (directory: string, path: string) =>
  queryOptions({
    ...codeFileOptions(directory, path),
    queryFn: ({ signal, client, queryKey }) =>
      readCodeFile(
        directory,
        path,
        signal,
        client.getQueryData(queryKey) ? undefined : currentSyntaxTheme(),
      ),
  });

export const codeLargeFileOptions = (directory: string, path: string, stamp: string) =>
  queryOptions({
    queryKey: ['code', 'large-file', directory, path, stamp],
    queryFn: ({ signal }) =>
      request(
        `${editorApiPath('largeFile')}?${params({ folder: directory, path })}`,
        CodeFileSchema,
        {
          signal,
        },
      ),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });

export const readCodeHead = (directory: string, path: string, signal: AbortSignal) =>
  request(`${editorApiPath('head')}?${params({ folder: directory, path })}`, CodeHeadSchema, {
    signal,
  });

export const readCodeBlame = (directory: string, path: string, line: number) =>
  request(
    `${editorApiPath('blame')}?${params({ folder: directory, path, line: String(line) })}`,
    CodeBlameSchema,
  );

export const readCodeEditorConfig = (directory: string, path: string) =>
  request(
    `${editorApiPath('editorConfig')}?${params({ folder: directory, path })}`,
    CodeEditorConfigSchema,
  );

export const saveCodeFile = (save: CodeFileSaveRequest) =>
  post(editorApiPath('file'), CodeTextFileSchema, save);

export const lintCodeText = async (directory: string, path: string, text: string) =>
  (await post(editorApiPath('lint'), CodeLintReportSchema, { folder: directory, path, text }))
    .problems;

export const replaceInCodeFiles = async (directory: string, files: readonly CodeReplaceFile[]) =>
  (await post(editorApiPath('replace'), CodeReplaceResultsSchema, { folder: directory, files }))
    .files;

export const codeImageUrl = (directory: string, path: string) =>
  `${editorApiPath('image')}?${params({ folder: directory, path })}`;

export const createCodeFile = (directory: string, path: string) =>
  post(editorApiPath('newFile'), CodeTextFileSchema, { folder: directory, path });

export const createCodeDirectory = (directory: string, path: string) =>
  post(editorApiPath('newFolder'), CodeDoneSchema, { folder: directory, path });

export const duplicateCodeFile = (directory: string, path: string) =>
  post(editorApiPath('duplicate'), CodeCopySchema, { folder: directory, path });

export const moveCodeEntry = (directory: string, from: string, to: string) =>
  post(editorApiPath('move'), CodeDoneSchema, { folder: directory, from, to });

/** To the Trash. `restore` comes back if this system's Trash has a way to undo it. */
export const trashCodeEntry = (directory: string, path: string) =>
  post(editorApiPath('trash'), CodeDoneSchema, { folder: directory, path });

export const trashEmptyCodeEntry = (directory: string, path: string) =>
  post(editorApiPath('trashEmpty'), CodeDoneSchema, { folder: directory, path });

export const restoreCodeEntry = (directory: string, path: string, restore: string) =>
  post(editorApiPath('restore'), CodeDoneSchema, { folder: directory, path, restore });
