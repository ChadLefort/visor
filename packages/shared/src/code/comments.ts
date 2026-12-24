import * as z from 'zod/mini';

import { DiffScopeSchema } from '../git/diff-scopes';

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
  commit: z.optional(z.string()),
});

export type CodeComment = z.infer<typeof CodeCommentSchema>;

export const MAX_REVIEW_TEXT = 4000;

export const MAX_SNIPPETS = 10;

export const withComment = (comments: readonly CodeComment[], comment: CodeComment) =>
  comments.some(({ id }) => id === comment.id)
    ? comments.map((item) => (item.id === comment.id ? comment : item))
    : [...comments, comment];

export const commentLine = ({ first, whole }: { first: number; whole?: true | undefined }) =>
  whole ? 0 : first;

export const commentEndLine = (comment: Pick<CodeComment, 'line' | 'endLine' | 'text'>) =>
  comment.endLine ?? comment.line + comment.text.split('\n').length - 1;
