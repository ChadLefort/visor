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

/**
 * The Code view's query keys. Each folder's files, searches and symbol lookups share a prefix, so
 * they're refreshed together.
 */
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

/**
 * The tree as the open tabs check it for files that have gone. It's read again when the folder's
 * watch hears a removal or a rescan, not on a timer.
 */
export const codeTabsTreeOptions = (folder: string) =>
  queryOptions({ ...codeTreeOptions(folder), queryKey: codeKeys.tabs(folder) });

const grepParams = ({ matchCase, wholeWord, paths, many }: CodeGrepOptions) => ({
  ...(matchCase ? { case: '1' } : {}),
  ...(wholeWord ? { word: '1' } : {}),
  ...(many ? { many: '1' } : {}),
  ...(paths ? { paths } : {}),
});

// Each keystroke asks FFF again; the last results stay up until the new ones land.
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

/**
 * All of a file too big to edit, which only the open editor asks for. The stamp is what's on disk, so
 * it's only read again when that changes, and it's let go as soon as nothing's showing it.
 */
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

/** The file as Git's HEAD has it, for the editor to compare with. */
export const readCodeHead = (folder: string, path: string, signal: AbortSignal) =>
  request(`${editorApiPath('head')}?${params({ folder, path })}`, CodeHeadSchema, { signal });

/** The commit that last changed a line of the file in HEAD, counting from one. */
export const readCodeBlame = (folder: string, path: string, line: number) =>
  request(
    `${editorApiPath('blame')}?${params({ folder, path, line: String(line) })}`,
    CodeBlameSchema,
  );

/** What `.editorconfig` files say about a file, which it opens without waiting for. */
export const readCodeEditorConfig = (folder: string, path: string) =>
  request(`${editorApiPath('editorConfig')}?${params({ folder, path })}`, CodeEditorConfigSchema);

export const saveCodeFile = (save: CodeFileSaveRequest) =>
  post(editorApiPath('file'), CodeTextFileSchema, save);

/** The project's lint results for this text. None at all means it doesn't parse yet. */
export const lintCodeText = async (folder: string, path: string, text: string) =>
  (await post(editorApiPath('lint'), CodeLintReportSchema, { folder, path, text })).problems;

/** Each file's edits, made on the revision they're about, with how each went. */
export const replaceInCodeFiles = async (folder: string, files: readonly CodeReplaceFile[]) =>
  (await post(editorApiPath('replace'), CodeReplaceResultsSchema, { folder, files })).files;

export const codeImageUrl = (folder: string, path: string) =>
  `${editorApiPath('image')}?${params({ folder, path })}`;

/** A new empty file, with any folders it needs. */
export const createCodeFile = (folder: string, path: string) =>
  post(editorApiPath('newFile'), CodeTextFileSchema, { folder, path });

/** A new empty folder, with any folders it needs. */
export const createCodeFolder = (folder: string, path: string) =>
  post(editorApiPath('newFolder'), CodeDoneSchema, { folder, path });

/** A copy beside the file, under a name the server picks. */
export const duplicateCodeFile = (folder: string, path: string) =>
  post(editorApiPath('duplicate'), CodeCopySchema, { folder, path });

export const moveCodeEntry = (folder: string, from: string, to: string) =>
  post(editorApiPath('move'), CodeDoneSchema, { folder, from, to });

/** To the Trash. `restore` comes back if this system's Trash has a way to undo it. */
export const trashCodeEntry = (folder: string, path: string) =>
  post(editorApiPath('trash'), CodeDoneSchema, { folder, path });

/** To the Trash, only if nothing's been put in it since it was made. */
export const trashEmptyCodeEntry = (folder: string, path: string) =>
  post(editorApiPath('trashEmpty'), CodeDoneSchema, { folder, path });

export const restoreCodeEntry = (folder: string, path: string, restore: string) =>
  post(editorApiPath('restore'), CodeDoneSchema, { folder, path, restore });
