import * as z from 'zod/mini';

import { DiffScopeSchema } from '../types';

export const CodeCommentSchema = z.object({
  id: z.string(),
  path: z.string(),
  line: z.int(),
  text: z.string(),
  note: z.optional(z.string()),
  endLine: z.optional(z.int()),
  whole: z.optional(z.literal(true)),
  replyTo: z.optional(z.object({ id: z.string(), text: z.string() })),
  oldSide: z.optional(DiffScopeSchema),
  scope: z.optional(DiffScopeSchema),
});

export type CodeComment = z.infer<typeof CodeCommentSchema>;

/** The line a comment starts on. One on the whole file sits above its first line. */
export const commentLine = ({ first, whole }: { first: number; whole?: true | undefined }) =>
  whole ? 0 : first;

export const commentEndLine = (comment: Pick<CodeComment, 'line' | 'endLine' | 'text'>) =>
  comment.endLine ?? comment.line + comment.text.split('\n').length - 1;
