import * as z from 'zod/mini';

import { SYNTAX_THEMES } from '../appearance/themes';

/** The most characters one request highlights; longer text shows plain. */
export const MAX_HIGHLIGHT_LENGTH = 200_000;

const SYNTAX_IDS = SYNTAX_THEMES.map(([id]) => id);

const tooLong = `Send up to ${MAX_HIGHLIGHT_LENGTH} characters to highlight.`;

const theme = z.optional(z.enum(SYNTAX_IDS));

/**
 * Text to color as the app's code view does, for a first paint already in color or a client that
 * can't run Shiki itself. The language comes from `language` when it names one Visor highlights,
 * else from `path`; the theme is the owner's unless one is named.
 */
export const CodeHighlightInputSchema = z.object({
  text: z.string({ error: tooLong }).check(z.maxLength(MAX_HIGHLIGHT_LENGTH, { error: tooLong })),
  path: z.optional(z.string().check(z.maxLength(4096))),
  language: z.optional(z.string().check(z.maxLength(40))),
  theme,
});

export type CodeHighlightInput = z.infer<typeof CodeHighlightInputSchema>;

/** A file in a code folder to color as it is on disk, which the answer's `revision` names. */
export const CodeHighlightQuerySchema = z.object({
  folder: z.string().check(z.minLength(1), z.maxLength(4096)),
  path: z.string().check(z.minLength(1), z.maxLength(4096)),
  language: z.optional(z.string().check(z.maxLength(40))),
  theme,
});

/**
 * A run of text: its length in UTF-16 code units, as JavaScript counts, its color's index in
 * `colors`, and Shiki's style bits when it has any: 1 italic, 2 bold, 4 underline.
 */
export const CodeRunSchema = z.union([
  z.tuple([z.number(), z.number()]),
  z.tuple([z.number(), z.number(), z.number()]),
]);

/**
 * The text's lines, split at each line break, as runs that cover each line. `colors[0]` is the
 * theme's foreground. Its ETag names the text, language and theme, so a repeat is answered 304.
 */
export const CodeHighlightSchema = z.object({
  language: z.string(),
  theme: z.enum(SYNTAX_IDS),
  background: z.string(),
  colors: z.array(z.string()),
  lines: z.array(z.array(CodeRunSchema)),
  /** For a file read from disk: the revision of the text that was colored. */
  revision: z.optional(z.string()),
});

export type CodeHighlight = z.infer<typeof CodeHighlightSchema>;
