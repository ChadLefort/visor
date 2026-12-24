import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatReview } from '@visor/editor/comments/feedback';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useEffectEvent } from 'react';

import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import type { ReviewDraftState } from '~/web/shared/review/draft';
import { markFeedbackSent } from '~/web/shared/review/waiting-feedback';

import type { PhoneDiff } from './phone-diff';

type SentReview = Pick<ReviewDraftState['draft'], 'note' | 'comments'>;

type ReviewTarget = {
  ticketKey: string;
  folder?: string;
  summary: string;
};

export const useSendReview = ({ ticketKey, folder: directory, summary }: ReviewTarget) => {
  const client = useQueryClient();

  return useMutation({
    // What's sent is passed along, so a comment added while it goes isn't taken for sent.
    mutationFn: (sent: SentReview) =>
      call(
        conversation.messages.$post({
          ...keyed(ticketKey),
          json: { content: formatReview(sent.note, sent.comments), requestId: crypto.randomUUID() },
        }),
      ),
    onSuccess: (_result, sent) => {
      markFeedbackSent(directory, { key: ticketKey, summary }, { review: sent });
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
    // The review stays here. No Try again: one that went would go twice.
    onError: (error) => toast.error("Couldn't send the review", { error }),
  });
};

export const usePhoneReview = (
  phone: PhoneDiff | undefined,
  { draft, save }: Pick<ReviewDraftState, 'draft' | 'save'>,
  send: () => void,
) => {
  const drafts = draft.comments.length;
  const saveNow = useEffectEvent(save);
  const sendNow = useEffectEvent(send);

  useEffect(
    () =>
      phone?.handleReview({
        addToReview: (comment) => saveNow(comment),
        sendReview: () => sendNow(),
      }),
    [phone],
  );
  useEffect(() => phone?.showReview(drafts), [phone, drafts]);
};
