import { useMutation, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { useState } from 'react';

import { useSession } from '~/web/auth/queries';
import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

export const useAnswer = (ticketKey: string, onSent?: () => void) => {
  const [requestId] = useState(() => crypto.randomUUID());
  const client = useQueryClient();
  const session = useSession();
  const authenticated = session.data?.authenticated === true;

  const answer = useMutation({
    mutationFn: (content: string) =>
      call(
        conversation.messages.$post({
          ...keyed(ticketKey),
          json: { content, requestId, images: [] },
        }),
      ),
    onSuccess: onSent,
    onSettled: () => {
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
  });

  const disabled = answer.isPending || !authenticated;

  const send = (content: string) => {
    if (content && !disabled) answer.mutate(content);
  };

  return { error: answer.error, disabled, send };
};
