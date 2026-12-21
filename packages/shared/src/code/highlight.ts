import * as z from 'zod/mini';

import { SYNTAX_THEMES } from '../appearance/themes';

export const MAX_HIGHLIGHT_LENGTH = 200_000;

const SYNTAX_IDS = SYNTAX_THEMES.map(([id]) => id);

const tooLong = `Send up to ${MAX_HIGHLIGHT_LENGTH} characters to highlight.`;

const theme = z.optional(z.enum(SYNTAX_IDS));

export const CodeHighlightInputSchema = z.object({
  text: z.string({ error: tooLong }).check(z.maxLength(MAX_HIGHLIGHT_LENGTH, { error: tooLong })),
  path: z.optional(z.string().check(z.maxLength(4096))),
  language: z.optional(z.string().check(z.maxLength(40))),
  theme,
});

// oxlint-disable-next-line visor/comments -- Shiki FontStyle bitmask and positional tuple wire format
/**
 * A run of text: its length in UTF-16 code units, as JavaScript counts, its color's index in
 * `colors`, and Shiki's style bits when it has any: 1 italic, 2 bold, 4 underline, 8 strikethrough.
 * Terminal output adds its background's index in `colors` when it has one.
 */
export const CodeRunSchema = z.union([
  z.tuple([z.number(), z.number()]),
  z.tuple([z.number(), z.number(), z.number()]),
  z.tuple([z.number(), z.number(), z.number(), z.number()]),
]);

export type CodeRun = z.infer<typeof CodeRunSchema>;

// oxlint-disable-next-line visor/comments -- cross-platform highlight wire contract and HTTP ETag caching
/**
 * The text's lines, split at each line break, as runs that cover each line. `colors[0]` is the
 * theme's foreground. Terminal output (`ansi`) comes back as `text`, without its escape sequences,
 * and the runs cover that. Its ETag names the text, language and theme, so a repeat is answered 304.
 */
export const CodeHighlightSchema = z.object({
  language: z.string(),
  theme: z.enum(SYNTAX_IDS),
  background: z.string(),
  colors: z.array(z.string()),
  lines: z.array(z.array(CodeRunSchema)),
  text: z.optional(z.string()),
});

export type CodeHighlight = z.infer<typeof CodeHighlightSchema>;
