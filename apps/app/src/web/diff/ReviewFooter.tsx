import { commentLocation } from '@visor/editor/comments/review';
import { Button } from '@visor/ui/controls';
import { Send, Trash2 } from 'lucide-react';
import type { FC } from 'react';

import { LazyMarkdownEditor } from '~/web/shared/markdown-editor/LazyMarkdownEditor';
import { type ReviewDraftState } from '~/web/shared/review/draft';

import { useSendReview } from './send-review';

type ReviewFooterProps = {
  ticketKey: string;
  review: ReviewDraftState;
  /** Where sent comments stay, and what they say they were sent to. */
  folder?: string;
  summary: string;
};

type PendingCommentsProps = { review: ReviewDraftState; isDisabled: boolean };

// Every comment, even one whose lines are gone from the diff, so it never goes unseen.
const PendingComments: FC<PendingCommentsProps> = ({ review, isDisabled }) => {
  const { comments } = review.draft;

  return (
    <details className="diff-review-pending">
      <summary className="disclosure-summary">
        {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
      </summary>
      <ul>
        {comments.map((comment) => (
          <li key={comment.id}>
            <span>
              <code>{comment.path}</code> {commentLocation(comment)}
            </span>
            <span className="diff-review-pending-text">{comment.note}</span>
            <Button
              className="button button-quiet"
              aria-label={`Delete the comment on ${comment.path} ${commentLocation(comment)}`}
              isDisabled={isDisabled}
              onPress={() => review.remove(comment.id)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
};

export const ReviewFooter: FC<ReviewFooterProps> = ({ ticketKey, review, folder, summary }) => {
  const { note, comments } = review.draft;
  const send = useSendReview({ ticketKey, folder, summary });

  if (!comments.length) return null;

  return (
    <section className="diff-review-footer" aria-label="Code review">
      <LazyMarkdownEditor
        label="Overall note (optional)"
        value={note}
        onChange={review.setNote}
        isDisabled={send.isPending}
        maxLength={4000}
      />
      <div className="diff-review-footer-actions">
        <PendingComments review={review} isDisabled={send.isPending} />
        <Button
          className="button button-primary"
          isDisabled={send.isPending}
          onPress={() => send.mutate({ note, comments })}
        >
          <Send size={16} aria-hidden="true" />
          {send.isPending ? 'Sending…' : 'Send review to Visor'}
        </Button>
      </div>
    </section>
  );
};
