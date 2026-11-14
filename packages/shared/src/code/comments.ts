import type { DiffScope } from '../types';

export type CodeComment = {
  id: string;
  path: string;
  line: number;
  text: string;
  note?: string;
  endLine?: number;
  whole?: true;
  replyTo?: { id: string; text: string };
  oldSide?: DiffScope;
  scope?: DiffScope;
};

export const commentEndLine = (comment: Pick<CodeComment, 'line' | 'endLine' | 'text'>) =>
  comment.endLine ?? comment.line + comment.text.split('\n').length - 1;
