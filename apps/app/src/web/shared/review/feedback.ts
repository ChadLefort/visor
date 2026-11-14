import { commentItem, formatReviewItems, type ReviewItem } from '@visor/editor/comments/review';
import { snippetLocation, snippetMessage } from '@visor/editor/comments/snippets';
import type { CodeComment } from '@visor/shared/code/comments';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';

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

/**
 * One message however it was gathered: comments from a diff or a file make a review, with what's
 * typed as its note, and plain yanks follow. A diff's own note only goes with its comments.
 */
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

/** Says so before sending, since the server would refuse it and the chips would stay in the way. */
export const assertFitsMessage = (content: string) => {
  if (content.length > MAX_MESSAGE_LENGTH)
    throw new Error('That’s too much for one message. Remove a chip, or send less at once.');
};
