import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatReview } from '@visor/editor/comments/review';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { useEffect, useEffectEvent } from 'react';

import { conversation, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';
import type { ReviewDraftState } from '@/web/shared/review/draft';
import { markFeedbackSent } from '@/web/shared/review/waiting-feedback';

import type { PhoneDiff } from './phone-diff';

type SentReview = Pick<ReviewDraftState['draft'], 'note' | 'comments'>;

type ReviewTarget = {
  ticketKey: string;
  folder?: string;
  summary: string;
};

export const useSendReview = ({ ticketKey, folder, summary }: ReviewTarget) => {
  const client = useQueryClient();

  // What's sent is passed along, so a comment added while it goes isn't taken for sent.
  return useMutation({
    mutationFn: (sent: SentReview) =>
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
};

/** Lets the iPhone app's Send review button send what the diff holds, and tells it how many comments there are. */
export const usePhoneReview = (phone: PhoneDiff | undefined, drafts: number, send: () => void) => {
  const sendNow = useEffectEvent(send);

  useEffect(() => phone?.handleReview({ sendReview: () => sendNow() }), [phone]);
  useEffect(() => phone?.showReview(drafts), [phone, drafts]);
};
