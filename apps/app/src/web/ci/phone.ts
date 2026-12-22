import { useMutation, useQueryClient } from '@tanstack/react-query';
import { phoneClients } from '@visor/shared/chats/resources';
import type { Ticket } from '@visor/shared/chats/ticket';
import { IMAGE_REFS_HEADERS } from '@visor/shared/images/attachments';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';

export const usePhone = (ticket: Ticket) => {
  const client = useQueryClient();
  const mutationKey = ['phone', ticket.key];

  // The controls and Try again both open through here, so neither sends while one is on its way.
  const open = (service: string) => {
    if (client.isMutating({ mutationKey }) === 0) change.mutate(service);
  };

  const change = useMutation({
    mutationKey,
    mutationFn: (service: string) =>
      call(
        conversation.phone.$post(
          { ...keyed(ticket.key), json: { service } },
          { init: { headers: IMAGE_REFS_HEADERS } },
        ),
      ),
    onSuccess: (snapshot) => client.setQueryData(snapshotKey(ticket.key), snapshot),
    onError: (error, service) =>
      toast.error(`Couldn't open ${service} on the phone`, {
        error,
        retry: () => open(service),
      }),
    onSettled: () => refreshDashboard(client, { streamed: true }),
  });

  return { change, clients: phoneClients(ticket), open };
};
