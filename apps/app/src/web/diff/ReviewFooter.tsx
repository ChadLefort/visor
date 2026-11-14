import { useMutation, useQueryClient } from '@tanstack/react-query';
import { commentLocation, formatReview } from '@visor/editor/comments/review';
import { call } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { Send, Trash2 } from 'lucide-react';
import type { FC } from 'react';

import { conversation, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { type ReviewDraftState } from '@/web/shared/review/draft';
import { markFeedbackSent } from '@/web/shared/review/waiting-feedback';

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
  const client = useQueryClient();
  const { note, comments } = review.draft;

  // What's sent is passed along, so a comment added while it goes isn't taken for sent.
  const send = useMutation({
    retry: false,
    mutationFn: (sent: Pick<typeof review.draft, 'note' | 'comments'>) =>
      call(
        conversation.messages.$post({
          ...keyed(ticketKey),
          json: { content: formatReview(sent.note, sent.comments), requestId: crypto.randomUUID() },
        }),
      ),
    onSuccess: (_result, sent) => {
      markFeedbackSent(folder, { key: ticketKey, summary }, { review: sent });
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
    // The review stays here. No Try again: one that went would go twice.
    onError: (error) => toast.error("Couldn't send the review", { error }),
  });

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
