import * as z from 'zod/mini';

import { SYNTAX_THEMES } from '../appearance/themes';

/** The most characters one request highlights; longer text shows plain. */
export const MAX_HIGHLIGHT_LENGTH = 200_000;

const SYNTAX_IDS = SYNTAX_THEMES.map(([id]) => id);

const tooLong = `Send up to ${MAX_HIGHLIGHT_LENGTH} characters to highlight.`;

/**
 * Code to color as the app's code view does, for what can't run Shiki itself, like the iPhone app.
 * The language comes from `language` when it names one Visor highlights, else from `path`.
 */
export const CodeHighlightInputSchema = z.object({
  text: z.string({ error: tooLong }).check(z.maxLength(MAX_HIGHLIGHT_LENGTH, { error: tooLong })),
  path: z.optional(z.string().check(z.maxLength(4096))),
  language: z.optional(z.string().check(z.maxLength(40))),
  /** A Shiki theme; left out, the one the owner's Visor theme uses. */
  theme: z.optional(z.enum(SYNTAX_IDS)),
});

export type CodeHighlightInput = z.infer<typeof CodeHighlightInputSchema>;

/** A run of text in one color. `style` is Shiki's bits, 1 italic, 2 bold and 4 underline, when set. */
export const CodeTokenSchema = z.object({
  text: z.string(),
  color: z.optional(z.string()),
  style: z.optional(z.number()),
});

/** The text's lines, each as its runs, with the theme's own colors around them. */
export const CodeHighlightSchema = z.object({
  language: z.string(),
  theme: z.enum(SYNTAX_IDS),
  foreground: z.string(),
  background: z.string(),
  lines: z.array(z.array(CodeTokenSchema)),
});

export type CodeHighlight = z.infer<typeof CodeHighlightSchema>;
