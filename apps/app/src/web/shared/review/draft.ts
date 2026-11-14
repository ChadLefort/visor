import type { CodeComment } from '@visor/shared/code/comments';
import { latest } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { review, type ReviewDraft } from '@/web/shared/review/store';

const EMPTY: ReviewDraft = { note: '', comments: [] };

export const reviewDraftOf = (ticketKey: string) => review.getState().drafts[ticketKey] ?? EMPTY;

// Read again first, so a change here can't drop one another window just made. An emptied draft
// goes, so a sent one leaves nothing kept.
const changeDraft = (ticketKey: string, change: (current: ReviewDraft) => ReviewDraft) => {
  const { [ticketKey]: current = EMPTY, ...rest } = latest(review).drafts;
  const draft = change(current);

  review.setState({
    drafts: draft.note || draft.comments.length ? { ...rest, [ticketKey]: draft } : rest,
  });
};

/** Drops what a message just carried, so a comment added or edited while it sent stays. */
export const clearSentReview = (ticketKey: string, sent: CodeComment[], sentNote = '') => {
  const went = ({ id, note }: CodeComment) =>
    sent.some((item) => item.id === id && item.note === note);

  changeDraft(ticketKey, (current) => {
    const comments = current.comments.filter((comment) => !went(comment));
    const note = current.note === sentNote ? '' : current.note;

    return comments.length || note ? { ...current, note, comments } : EMPTY;
  });
};

export const useReviewDraft = (ticketKey: string) => {
  const draft = useStore(review, (state) => state.drafts[ticketKey] ?? EMPTY);

  return {
    draft,
    setNote: (note: string) => changeDraft(ticketKey, (current) => ({ ...current, note })),
    /** `head` pins the draft to the commit its first comment was written against. */
    save: (comment: CodeComment, head?: string) =>
      changeDraft(ticketKey, (current) => ({
        ...current,
        ...(head && !current.head ? { head } : {}),
        comments: current.comments.some((item) => item.id === comment.id)
          ? current.comments.map((item) => (item.id === comment.id ? comment : item))
          : [...current.comments, comment],
      })),
    remove: (id: string) =>
      changeDraft(ticketKey, (current) => ({
        ...current,
        comments: current.comments.filter((item) => item.id !== id),
      })),
    clear: () => changeDraft(ticketKey, () => EMPTY),
  };
};

export type ReviewDraftState = ReturnType<typeof useReviewDraft>;
