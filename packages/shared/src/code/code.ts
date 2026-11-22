import escapeStringRegexp from 'escape-string-regexp';
import * as z from 'zod/mini';

import { CodeHighlightSchema } from './highlight';

/** A file's Git change in the file tree's terms. Clean files have none. */
export const CodeStatusSchema = z.enum(['added', 'deleted', 'modified', 'renamed', 'untracked']);

export type CodeStatus = z.infer<typeof CodeStatusSchema>;

/**
 * A folder the Code view can browse: an item's worktree or folder, a project or a repository.
 * `terminal` is the shell that opens there: the item's own for a worktree.
 */
export const CodeFolderSchema = z.object({
  path: z.string(),
  name: z.string(),
  detail: z.string(),
  terminal: z.string(),
});

export type CodeFolder = z.infer<typeof CodeFolderSchema>;

export const CodeFoldersSchema = z.array(CodeFolderSchema);

/** What `.editorconfig` files say about one file. Whatever they don't say is left out. */
export const CodeEditorConfigSchema = z.object({
  indentStyle: z.optional(z.enum(['tab', 'space'])),
  indentSize: z.optional(z.number()),
  tabWidth: z.optional(z.number()),
  endOfLine: z.optional(z.enum(['lf', 'crlf'])),
});

export type CodeEditorConfig = z.infer<typeof CodeEditorConfigSchema>;

/** A terminal that opens in a project or repository folder rather than an item's. */
export const CODE_TERMINAL = /^code-[0-9a-f]{16}$/;

export const CodeTreeFileSchema = z.object({
  path: z.string(),
  status: z.optional(CodeStatusSchema),
});

export type CodeTreeFile = z.infer<typeof CodeTreeFileSchema>;

export const CodeTreeSchema = z.object({
  files: z.array(CodeTreeFileSchema),
  /** Real folders with nothing in them, which the index can't list since it only knows files. */
  folders: z.optional(z.array(z.string())),
  truncated: z.boolean(),
  scanning: z.optional(z.boolean()),
});

export type CodeTree = z.infer<typeof CodeTreeSchema>;

export const CodeLineMatchSchema = z.object({
  path: z.string(),
  line: z.number(),
  text: z.string(),
  ranges: z.array(z.tuple([z.int(), z.int()])),
});

export type CodeLineMatch = z.infer<typeof CodeLineMatchSchema>;

export const CODE_SEARCH_MODES = ['files', 'plain', 'regex', 'fuzzy'] as const;

export type CodeSearchMode = (typeof CODE_SEARCH_MODES)[number];

export const CodeSearchSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('files'),
    files: z.array(CodeTreeFileSchema),
    total: z.number(),
    line: z.optional(z.number()),
  }),
  z.object({
    mode: z.literal('grep'),
    lines: z.array(CodeLineMatchSchema),
    error: z.optional(z.string()),
    stoppedEarly: z.optional(z.boolean()),
  }),
]);

export type CodeSearch = z.infer<typeof CodeSearchSchema>;

/** How a grep narrows what it finds, beyond the query. */
export type CodeGrepOptions = {
  /** Exact case, rather than ignoring it for a lowercase search. */
  matchCase?: boolean;
  wholeWord?: boolean;
  /** Which files, like `src/**, !*.test.ts`. */
  paths?: string;
  /** A bigger page, for replacing what's found rather than looking through it. */
  many?: boolean;
};

/** A change to a file's text, by offsets into it. */
export const CodeEditSchema = z
  .object({ from: z.int().check(z.gte(0)), to: z.int(), text: z.string() })
  .check(z.refine(({ from, to }) => to >= from));

export type CodeEdit = z.infer<typeof CodeEditSchema>;

// In order and apart, which is what makes one offset mean the same to the next.
const inOrder = (edits: readonly CodeEdit[]) =>
  edits.every((edit, index) => index === 0 || (edits[index - 1]?.to ?? 0) <= edit.from);

/**
 * What a replace changes in one file, and the revision those offsets are about. A revision is
 * required, so it can never land on a change it didn't see.
 */
export const CodeReplaceFileSchema = z.object({
  path: z.string(),
  revision: z.string().check(z.minLength(1)),
  edits: z.array(CodeEditSchema).check(z.minLength(1), z.refine(inOrder)),
});

export type CodeReplaceFile = z.infer<typeof CodeReplaceFileSchema>;

/** Each file stands alone, so one that changed on disk doesn't stop the others. */
export const CodeReplaceResultSchema = z.discriminatedUnion('ok', [
  z.object({ path: z.string(), ok: z.literal(true), revision: z.string(), size: z.number() }),
  z.object({
    path: z.string(),
    ok: z.literal(false),
    reason: z.enum(['changed', 'failed']),
    message: z.string(),
  }),
]);

export type CodeReplaceResult = z.infer<typeof CodeReplaceResultSchema>;

export const CodeReplaceResultsSchema = z.object({ files: z.array(CodeReplaceResultSchema) });

export const CodeTextFileSchema = z.object({
  path: z.string(),
  size: z.number(),
  text: z.string(),
  revision: z.string(),
  /** Named when it isn't UTF-8. */
  encoding: z.optional(z.string()),
  /** Why saving is refused, which makes the file read-only. */
  refused: z.optional(z.string()),
  /** Too big to edit, so it shows without colors, Git marks or a language server. */
  large: z.optional(z.literal(true)),
  /** Its colors in the theme the read named, when the server had them quickly. */
  highlight: z.optional(CodeHighlightSchema),
});

export const CodeFileSchema = z.union([
  CodeTextFileSchema,
  z.object({
    path: z.string(),
    size: z.number(),
    unavailable: z.string(),
    /** Over the limit to edit but not to show: what the editor asks for the rest of it by. */
    largeStamp: z.optional(z.string()),
  }),
]);

export type CodeFile = z.infer<typeof CodeFileSchema>;

/** Which listed files changed on disk, or `rescan` when there's no saying and it's time to look. */
export const CodeChangesSchema = z.object({
  changed: z.array(z.string()),
  removed: z.array(z.string()),
  rescan: z.optional(z.literal(true)),
});

export type CodeChanges = z.infer<typeof CodeChangesSchema>;

/** A file as Git's HEAD has it, or why there's nothing to compare it with. */
export const CodeHeadSchema = z.union([
  z.object({ text: z.string() }),
  z.object({ unavailable: z.string() }),
]);

export type CodeHead = z.infer<typeof CodeHeadSchema>;

const PlaceSchema = z.object({ line: z.number(), character: z.number() });

/** What the project's linter says, in a language server's terms, labelled with the rule. */
export const CodeLintProblemSchema = z.object({
  range: z.object({ start: PlaceSchema, end: PlaceSchema }),
  severity: z.union([z.literal(1), z.literal(2)]),
  code: z.string(),
  message: z.string(),
});

export type CodeLintProblem = z.infer<typeof CodeLintProblemSchema>;

/** No problems at all, rather than an empty list, means the text doesn't parse yet. */
export const CodeLintReportSchema = z.object({
  problems: z.nullable(z.array(CodeLintProblemSchema)),
});

/** The commit that last changed a line, as Git reports it. It's all plain text from a repository. */
export const CodeBlameSchema = z.object({
  commit: z.string(),
  author: z.string(),
  date: z.string(),
  subject: z.string(),
});

export type CodeBlame = z.infer<typeof CodeBlameSchema>;

/** A change to the tree that's done. `restore` comes back if this system's Trash can undo it. */
export const CodeDoneSchema = z.object({ ok: z.literal(true), restore: z.optional(z.string()) });

/** Where a copy went, under the name the server picked. */
export const CodeCopySchema = z.object({ path: z.string() });

/** A file in one of the Code view's folders, which most of its changes are about. */
export const CodePathSchema = z.object({ folder: z.string(), path: z.string() });

export const CodeSaveSchema = z.object({
  folder: z.string(),
  path: z.string(),
  text: z.string(),
  /** Left out, the save overwrites what's on disk. */
  revision: z.optional(z.string()),
  /** Through the project's formatter first, if it has one. */
  format: z.optional(z.boolean()),
});

export type CodeFileSaveRequest = z.infer<typeof CodeSaveSchema>;

/** Text the page holds, which is only ever looked at. */
export const CodeLintSchema = z.object({ folder: z.string(), path: z.string(), text: z.string() });

export const CodeReplaceSchema = z.object({
  folder: z.string(),
  files: z.array(CodeReplaceFileSchema),
});

export const CodeMoveSchema = z.object({ folder: z.string(), from: z.string(), to: z.string() });

/** `restore` is what the Trash called it. */
export const CodeRestoreSchema = z.object({
  folder: z.string(),
  path: z.string(),
  restore: z.string(),
});

/** One JSON-RPC message for a language server, as text, passed on untouched. */
export const CodeLspMessageSchema = z.object({ message: z.string() });

/** Why a language server isn't there, when the backend knows. */
export const CodeLspUnavailableSchema = z.object({ reason: z.optional(z.string()) });

/** A file's text with these edits made, which are in order and don't overlap. */
export const applyCodeEdits = (text: string, edits: readonly CodeEdit[]) => {
  let result = '';
  let at = 0;

  for (const edit of edits) {
    result += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }

  return result + text.slice(at);
};

/** A search as whole words, which FFF has no option for but its regex can say. */
export const wholeWordPattern = (query: string, mode: 'plain' | 'regex') =>
  mode === 'plain' ? `\\b${escapeStringRegexp(query)}\\b` : `\\b(?:${query})\\b`;
