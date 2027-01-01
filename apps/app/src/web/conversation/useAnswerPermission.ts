import { useMutation, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';

import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

export const useAnswerPermission = (ticketKey: string, id: string) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (optionId?: string) =>
      call(
        conversation.permission.$post({
          ...keyed(ticketKey),
          json: { id, ...(optionId ? { optionId } : {}) },
        }),
      ),
    onSettled: () => refreshDashboard(client, { conversation: ticketKey, streamed: true }),
  });
};
