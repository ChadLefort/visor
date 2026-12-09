import { getFiletypeFromFileName } from '@pierre/diffs';
import { commentHint, commentIdLine } from '@visor/shared/code/comment-ids';
import { commentEndLine } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';

const REVIEW_HEADING = '## Code review';

export const commentLocation = (comment: CodeComment) => {
  const side = comment.oldSide ? 'old' : 'new';
  const start = comment.line;
  const end = commentEndLine(comment);

  return start === end ? `${side} line ${start}` : `${side} lines ${start}–${end}`;
};

export const pathAndLines = (path: string, first: number, last: number) =>
  first === last ? `${path}:${first}` : `${path}:${first}-${last}`;

type Located = Pick<CodeComment, 'path' | 'line' | 'endLine' | 'text' | 'whole'>;

export const snippetLocation = (comment: Located) =>
  comment.whole ? comment.path : pathAndLines(comment.path, comment.line, commentEndLine(comment));

const fenceFor = (text: string) => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));

  return '`'.repeat(Math.max(3, longest + 1));
};

const fenced = (code: string, file: string) => {
  const fence = fenceFor(code);

  return `${fence}${getFiletypeFromFileName(file)}\n${code.trimEnd()}\n${fence}`;
};

export const snippetMessage = (snippet: CodeComment) =>
  snippet.whole
    ? `\`${snippet.path}\``
    : `\`${snippetLocation(snippet)}\`\n${fenced(snippet.text, snippet.path)}`;

export type ReviewItem = {
  label: string;
  file: string;
  where?: string;
  excerpt: string;
  text: string;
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

export const commentChipLabel = (comment: Located & Pick<CodeComment, 'oldSide'>) =>
  comment.oldSide ? `${snippetLocation(comment)} (old)` : snippetLocation(comment);

export const isReviewMessage = (text: string) => text.startsWith(`${REVIEW_HEADING}\n`);
