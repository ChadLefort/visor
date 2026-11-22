import { getFiletypeFromFileName } from '@pierre/diffs';
import { commentHint, commentIdLine } from '@visor/shared/code/comment-ids';
import { type CodeComment, commentEndLine } from '@visor/shared/code/comments';

const REVIEW_HEADING = '## Code review';

export const commentLocation = (comment: CodeComment) => {
  const side = comment.oldSide ? 'old' : 'new';
  const start = comment.line;
  const end = commentEndLine(comment);

  return start === end ? `${side} line ${start}` : `${side} lines ${start}–${end}`;
};

/** Where a snippet came from, as `src/app.ts:4` or `src/app.ts:4-6`. */
export const snippetLocation = (
  comment: Pick<CodeComment, 'path' | 'line' | 'endLine' | 'text' | 'whole'>,
) => {
  const { path, line, whole } = comment;

  if (whole) return path;

  const last = commentEndLine(comment);

  return last === line ? `${path}:${line}` : `${path}:${line}-${last}`;
};

// A fence longer than any run of backticks in the code, so the code can't close it.
const fenceFor = (text: string) => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));

  return '`'.repeat(Math.max(3, longest + 1));
};

export const snippetMessage = (snippet: CodeComment) => {
  if (snippet.whole) return `\`${snippet.path}\``;

  const fence = fenceFor(snippet.text);
  const language = /\.(\w+)$/.exec(snippet.path)?.[1] ?? '';

  return `\`${snippetLocation(snippet)}\`\n${fence}${language}\n${snippet.text}\n${fence}`;
};

const fenced = (code: string, file: string) => {
  const fence = fenceFor(code);

  return `${fence}${getFiletypeFromFileName(file)}\n${code.trimEnd()}\n${fence}`;
};

/** One thing a review says, from a diff or from a file. */
export type ReviewItem = {
  label: string;
  file: string;
  where?: string;
  excerpt: string;
  text: string;
  /** What the agent resolves it by. */
  id?: string;
};

export const commentItem = (comment: CodeComment): ReviewItem => ({
  label: comment.path,
  file: comment.path,
  where: commentLocation(comment),
  excerpt: comment.text,
  text: comment.note ?? '',
  id: comment.id,
});

export const formatReviewItems = (note: string, items: ReviewItem[]) =>
  [
    items.some(({ id }) => id) ? commentHint(REVIEW_HEADING) : REVIEW_HEADING,
    note.trim(),
    ...items.map(({ label, file, where, excerpt, text, id }, index) =>
      [
        `### ${index + 1}. \`${label}\`${where ? ` ${where}` : ''}${id ? `\n${commentIdLine(id)}` : ''}`,
        excerpt.trim() ? fenced(excerpt, file) : '',
        text.trim(),
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
  ]
    .filter(Boolean)
    .join('\n\n');

export const formatReview = (note: string, comments: CodeComment[]) =>
  formatReviewItems(note, comments.map(commentItem));

/** Where a comment points, as a chip names it. */
export const commentChipLabel = (comment: CodeComment) => {
  const end = commentEndLine(comment);

  return `${comment.path}:${comment.line === end ? comment.line : `${comment.line}-${end}`}${comment.oldSide ? ' (old)' : ''}`;
};

export const isReviewMessage = (text: string) => text.startsWith(`${REVIEW_HEADING}\n`);
