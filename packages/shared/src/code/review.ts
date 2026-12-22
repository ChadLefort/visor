import { shortCommit } from '../git/commit-ids';
import { commentEndLine } from './comments';
import type { CodeComment } from './comments';

export const REVIEW_HEADING = '## Code review';

const MAX_REVIEW_LINES = 100;

export const REVIEW_RANGE_ERROR = `Choose up to ${MAX_REVIEW_LINES} changed lines on one side of the diff.`;

type Side = 'deletions' | 'additions';

type LineRange = {
  start: number;
  end: number;
  side?: Side | undefined;
  endSide?: Side | undefined;
};

export const commentRange = (range: LineRange) => {
  if (range.endSide !== undefined && range.endSide !== range.side) return undefined;

  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);

  if (start < 1 || end - start >= MAX_REVIEW_LINES) return undefined;

  return { side: range.side === 'deletions' ? ('old' as const) : ('new' as const), start, end };
};

export const commentLocation = (comment: CodeComment) => {
  const side = comment.oldSide ? 'old' : 'new';
  const start = comment.line;
  const end = commentEndLine(comment);

  const lines = start === end ? `line ${start}` : `lines ${start}–${end}`;
  const commit = comment.commit ? ` in commit ${shortCommit(comment.commit)}` : '';

  return `${side} ${lines}${commit}`;
};

export const pathAndLines = (path: string, first: number, last: number) =>
  first === last ? `${path}:${first}` : `${path}:${first}-${last}`;

type Located = Pick<CodeComment, 'path' | 'line' | 'endLine' | 'text' | 'whole'>;

export const snippetLocation = (comment: Located) =>
  comment.whole ? comment.path : pathAndLines(comment.path, comment.line, commentEndLine(comment));

export const commentChipLabel = (comment: Located & Pick<CodeComment, 'oldSide'>) =>
  comment.oldSide ? `${snippetLocation(comment)} (old)` : snippetLocation(comment);

export const isReviewMessage = (text: string) => text.startsWith(`${REVIEW_HEADING}\n`);
