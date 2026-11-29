import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import {
  CodeBlameSchema,
  CodeCopySchema,
  CodeDoneSchema,
  CodeEditorConfigSchema,
  type CodeFileSaveRequest,
  CodeFileSchema,
  CodeFoldersSchema,
  type CodeGrepOptions,
  CodeHeadSchema,
  CodeLintReportSchema,
  type CodeReplaceFile,
  CodeReplaceResultsSchema,
  type CodeSearchMode,
  CodeSearchSchema,
  CodeTextFileSchema,
  CodeTreeSchema,
} from '@visor/shared/code/code';
import { editorApiPath } from '@visor/shared/code/paths';
import { post, request } from '@visor/ui/api';
import { currentSyntaxTheme } from '@visor/ui/themes/syntax';

const params = (values: Record<string, string>) => new URLSearchParams(values).toString();

export const codeKeys = {
  folders: ['code', 'folders'],
  tree: (folder: string) => ['code', 'tree', folder],
  /** The tree as the tabs look at it, apart so their look doesn't refresh the tree. */
  tabs: (folder: string) => ['code', 'tree', folder, 'tabs'],
  files: (folder: string) => ['code', 'file', folder],
  searches: (folder: string) => ['code', 'search', folder],
  calls: (folder: string) => ['code', 'calls', folder],
  symbols: (folder: string) => ['code', 'symbols', folder],
} as const;

export const codeFoldersOptions = queryOptions({
  queryKey: codeKeys.folders,
  queryFn: ({ signal }) => request(editorApiPath('folders'), CodeFoldersSchema, { signal }),
  staleTime: 30_000,
});

export const codeTreeOptions = (folder: string) =>
  queryOptions({
    queryKey: codeKeys.tree(folder),
    queryFn: ({ signal }) =>
      request(`${editorApiPath('tree')}?${params({ folder })}`, CodeTreeSchema, { signal }),
    retry: false,
  });

export const codeTabsTreeOptions = (folder: string) =>
  queryOptions({ ...codeTreeOptions(folder), queryKey: codeKeys.tabs(folder) });

const grepParams = ({ matchCase, wholeWord, paths, many }: CodeGrepOptions) => ({
  ...(matchCase ? { case: '1' } : {}),
  ...(wholeWord ? { word: '1' } : {}),
  ...(many ? { many: '1' } : {}),
  ...(paths ? { paths } : {}),
});

export const codeSearchOptions = (
  folder: string,
  mode: CodeSearchMode,
  q: string,
  options: CodeGrepOptions = {},
) =>
  queryOptions({
    queryKey: [...codeKeys.searches(folder), mode, q, options],
    queryFn: ({ signal }) =>
      request(
        `${editorApiPath('search')}?${params({ folder, mode, q, ...grepParams(options) })}`,
        CodeSearchSchema,
        {
          signal,
        },
      ),
    // Another folder's results would open the same path in this one.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === folder ? previous : undefined,
    staleTime: 5_000,
    retry: false,
  });

const readCodeFile = (folder: string, path: string, signal: AbortSignal, theme?: SyntaxTheme) =>
  request(
    `${editorApiPath('file')}?${params({ folder, path, ...(theme ? { theme } : {}) })}`,
    CodeFileSchema,
    { signal },
  );

/** A file as a background read takes it, without colors, which would only cost the server time. */
export const codeFileOptions = (folder: string, path: string) =>
  queryOptions({
    queryKey: [...codeKeys.files(folder), path],
    queryFn: ({ signal }) => readCodeFile(folder, path, signal),
    placeholderData: keepPreviousData,
    staleTime: 5_000,
    retry: false,
  });

/**
 * A file as it's shown. Its first read asks for its colors in this device's theme, for the editor to
 * open in. Later reads, like the one after a save, change nothing on screen, since the open editor
 * only takes colors as it opens. The theme stays out of the key, which saves and reloads write to,
 * so colors are checked against it as they're used.
 */
export const shownCodeFileOptions = (folder: string, path: string) =>
  queryOptions({
    ...codeFileOptions(folder, path),
    queryFn: ({ signal, client, queryKey }) =>
      readCodeFile(
        folder,
        path,
        signal,
        client.getQueryData(queryKey) ? undefined : currentSyntaxTheme(),
      ),
  });

export const codeLargeFileOptions = (folder: string, path: string, stamp: string) =>
  queryOptions({
    queryKey: ['code', 'large-file', folder, path, stamp],
    queryFn: ({ signal }) =>
      request(`${editorApiPath('largeFile')}?${params({ folder, path })}`, CodeFileSchema, {
        signal,
      }),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });

export const readCodeHead = (folder: string, path: string, signal: AbortSignal) =>
  request(`${editorApiPath('head')}?${params({ folder, path })}`, CodeHeadSchema, { signal });

/** The commit that last changed a line of the file in HEAD, counting from one. */
export const readCodeBlame = (folder: string, path: string, line: number) =>
  request(
    `${editorApiPath('blame')}?${params({ folder, path, line: String(line) })}`,
    CodeBlameSchema,
  );

export const readCodeEditorConfig = (folder: string, path: string) =>
  request(`${editorApiPath('editorConfig')}?${params({ folder, path })}`, CodeEditorConfigSchema);

export const saveCodeFile = (save: CodeFileSaveRequest) =>
  post(editorApiPath('file'), CodeTextFileSchema, save);

/** The project's lint results for this text. None at all means it doesn't parse yet. */
export const lintCodeText = async (folder: string, path: string, text: string) =>
  (await post(editorApiPath('lint'), CodeLintReportSchema, { folder, path, text })).problems;

export const replaceInCodeFiles = async (folder: string, files: readonly CodeReplaceFile[]) =>
  (await post(editorApiPath('replace'), CodeReplaceResultsSchema, { folder, files })).files;

export const codeImageUrl = (folder: string, path: string) =>
  `${editorApiPath('image')}?${params({ folder, path })}`;

export const createCodeFile = (folder: string, path: string) =>
  post(editorApiPath('newFile'), CodeTextFileSchema, { folder, path });

export const createCodeFolder = (folder: string, path: string) =>
  post(editorApiPath('newFolder'), CodeDoneSchema, { folder, path });

export const duplicateCodeFile = (folder: string, path: string) =>
  post(editorApiPath('duplicate'), CodeCopySchema, { folder, path });

export const moveCodeEntry = (folder: string, from: string, to: string) =>
  post(editorApiPath('move'), CodeDoneSchema, { folder, from, to });

/** To the Trash. `restore` comes back if this system's Trash has a way to undo it. */
export const trashCodeEntry = (folder: string, path: string) =>
  post(editorApiPath('trash'), CodeDoneSchema, { folder, path });

export const trashEmptyCodeEntry = (folder: string, path: string) =>
  post(editorApiPath('trashEmpty'), CodeDoneSchema, { folder, path });

export const restoreCodeEntry = (folder: string, path: string, restore: string) =>
  post(editorApiPath('restore'), CodeDoneSchema, { folder, path, restore });
