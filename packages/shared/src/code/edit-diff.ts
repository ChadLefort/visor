import * as z from 'zod/mini';

import { SCHEMES, SYNTAX_THEMES } from '../appearance/themes';

/** The most an edit's diffs may hold to come colored from the server; longer ones color themselves. */
export const MAX_EDIT_DIFF_LENGTH = 100_000;

/**
 * A Write or Edit call's diff as a conversation shows it, to draw in the viewer's theme: the tool's
 * patch when it kept one, else each replacement's text before and after.
 */
export const EditDiffInputSchema = z.object({
  path: z.string().check(z.maxLength(4096)),
  edits: z.array(z.object({ before: z.string(), after: z.string() })),
  patch: z.optional(z.string()),
  theme: z.enum(SYNTAX_THEMES.map(([id]) => id)),
  themeType: z.enum(SCHEMES),
});

export type EditDiffInput = z.infer<typeof EditDiffInputSchema>;

/** Each diff's HTML in the order they're drawn, or none when the edit is too long to color here. */
export const EditDiffSchema = z.object({ html: z.optional(z.array(z.string())) });
