import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RestoredMessageSchema } from '@visor/shared/chats/conversation';
import type { RestoredMessage } from '@visor/shared/chats/conversation';
import type { WorkflowMode } from '@visor/shared/workflow/workflow-policy';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import * as z from 'zod/mini';

import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

type TicketAction =
  | { action: 'stop' | 'open-browser' | 'stop-browser' | 'remove' }
  | { action: 'approve'; stage: string }
  | { action: 'send-now'; id: string }
  | { action: 'send-all-now'; ids: string[] }
  | { action: 'mode'; mode: WorkflowMode }
  | { action: 'compact'; instructions?: string };

const send = (key: string, command: TicketAction) => {
  switch (command.action) {
    case 'send-all-now':
      return conversation['send-all-now'].$post({ ...keyed(key), json: { ids: command.ids } });
    case 'send-now':
      return conversation[command.action].$post({ ...keyed(key), json: { id: command.id } });
    case 'mode':
      return conversation.mode.$post({ ...keyed(key), json: { mode: command.mode } });
    case 'approve':
      return conversation.approve.$post({ ...keyed(key), json: { stage: command.stage } });
    case 'open-browser':
      return conversation['open-browser'].$post({ ...keyed(key), json: {} });
    case 'compact':
      return conversation.compact.$post({
        ...keyed(key),
        json: { instructions: command.instructions },
      });
    default:
      return conversation[command.action].$post(keyed(key));
  }
};

const failureTitle = (command: TicketAction) => {
  switch (command.action) {
    case 'approve':
      return "Couldn't start the next stage";
    case 'stop':
      return "Couldn't stop the chat";
    case 'open-browser':
      return "Couldn't open the browser";
    case 'stop-browser':
      return "Couldn't close the browser";
    case 'remove':
      return "Couldn't remove the chat";
    case 'send-now':
      return "Couldn't send the message now";
    case 'send-all-now':
      return "Couldn't send the messages now";
    case 'mode':
      return `Couldn't switch to ${command.mode} mode`;
    case 'compact':
      return "Couldn't compact the chat";
  }
};

export const removeConversation = (key: string) => call(send(key, { action: 'remove' }));

/**
 * `toastFailures` raises a failed action as a toast, for a caller whose control may be gone by the
 * time it fails, like a menu that closed or a list that emptied. The rest say so themselves.
 */
export const useTicketAction = (key: string, { toastFailures = false } = {}) => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: ['ticket-action', key],
    retry: false,
    mutationFn: (command: TicketAction) => call(send(key, command)),
    onError: (error, command) => {
      if (toastFailures) toast.error(failureTitle(command), { error });
    },
    onSettled: () => {
      void refreshDashboard(client, { conversation: key, streamed: true });
    },
  });
};

export const useWithdrawMessage = (key: string, restore: (message: RestoredMessage) => void) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: async (id: string) =>
      z.parse(
        RestoredMessageSchema,
        await call(conversation.withdraw.$post({ ...keyed(key), json: { id } })),
      ),
    onSuccess: restore,
    onError: (error) => toast.error("Couldn't take the message back", { error }),
    onSettled: () => {
      void refreshDashboard(client, { conversation: key, streamed: true });
    },
  });
};
