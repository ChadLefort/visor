import {
  commentItem,
  formatReviewItems,
  snippetLocation,
  snippetMessage,
} from '@visor/editor/comments/review';
import type { ReviewItem } from '@visor/editor/comments/review';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { CodeComment } from '@visor/shared/code/comments';

const snippetWhere = ({ whole, replyTo }: CodeComment) => {
  if (replyTo) return { where: `replying to “${replyTo.text}”` };

  return whole ? { where: '(whole file)' } : {};
};

// A reply carries the id of its thread, so that's what the agent answers or resolves.
const snippetItem = (snippet: CodeComment): ReviewItem => ({
  label: snippetLocation(snippet),
  file: snippet.path,
  ...snippetWhere(snippet),
  excerpt: snippet.text,
  text: snippet.note ?? '',
  id: snippet.replyTo?.id ?? snippet.id,
});

type Feedback = {
  typed: string;
  note?: string;
  comments?: CodeComment[];
  snippets?: CodeComment[];
};

export const feedbackMessage = ({ typed, note = '', comments = [], snippets = [] }: Feedback) => {
  const items = [
    ...comments.map(commentItem),
    ...snippets.filter((snippet) => snippet.note).map(snippetItem),
  ];

  const opening = items.length
    ? formatReviewItems(
        [comments.length ? note.trim() : '', typed].filter(Boolean).join('\n\n'),
        items,
      )
    : typed;

  return [opening, ...snippets.filter((snippet) => !snippet.note).map(snippetMessage)]
    .filter(Boolean)
    .join('\n\n');
};

export const assertFitsMessage = (content: string) => {
  if (content.length > MAX_MESSAGE_LENGTH) {
    throw new Error('That’s too much for one message. Remove a chip, or send less at once.');
  }
};
