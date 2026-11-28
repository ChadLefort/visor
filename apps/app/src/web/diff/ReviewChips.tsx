import { commentChipLabel } from '@visor/editor/comments/review';
import { IconButton } from '@visor/ui/controls';
import { MessageSquareText, X } from 'lucide-react';
import type { FC } from 'react';

import { useReviewDraft } from '~/web/shared/review/draft';

import '~/web/shared/attachments/assets/file-attachments.css';
import '~/web/shared/attachments/assets/image-attachments.css';

/** Comments from this ticket's diff, waiting above the composer as part of the next message. */
export const ReviewChips: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const review = useReviewDraft(ticketKey);
  const { comments } = review.draft;

  if (!comments.length) return null;

  return (
    <ul className="image-chips" aria-label="Review comments">
      {comments.map((comment) => {
        const label = commentChipLabel(comment);
        const note = comment.note ?? '';

        return (
          <li key={comment.id} className="image-chip">
            <span className="image-chip-open file-chip-open" title={`${label}\n${note}`}>
              <MessageSquareText size={16} aria-hidden="true" />
              <span>
                {label.split('/').pop()} · {note}
              </span>
            </span>
            <IconButton
              className="image-chip-remove"
              label={`Remove the comment on ${label}`}
              onPress={() => review.remove(comment.id)}
            >
              <X size={14} />
            </IconButton>
          </li>
        );
      })}
    </ul>
  );
};
