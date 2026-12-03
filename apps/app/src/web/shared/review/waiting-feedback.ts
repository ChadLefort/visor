import { markSent, pendingSnippets } from '@visor/editor/comments/snippets';
import type { CodeComment } from '@visor/shared/code/comments';

import { clearSentReview, reviewDraftOf } from '~/web/shared/review/draft';

type Feedback = {
  snippets?: CodeComment[];
  review?: { note: string; comments: CodeComment[] };
};

/** Snapshot what this message carries so edits made while sending keep waiting. */
export const waitingFeedback = (directory: string | undefined, key?: string) => ({
  snippets: pendingSnippets(directory),
  review: key ? reviewDraftOf(key) : undefined,
});

export const markFeedbackSent = (
  directory: string | undefined,
  to: { key: string; summary: string },
  { snippets = [], review }: Feedback,
) => {
  markSent(directory, [...snippets, ...(review?.comments ?? [])], to);

  if (review?.comments.length) clearSentReview(to.key, review.comments, review.note);
};
