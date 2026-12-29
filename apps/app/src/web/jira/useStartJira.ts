import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import type { StartVm } from '@visor/shared/chats/chats';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { conversations, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { runsInOptions } from '~/web/vms/hooks';
import type { StartPlace } from '~/web/vms/hooks';
import { useStartQuestion } from '~/web/vms/useStartQuestion';

import { issueOptions } from './queries';

export const ticketPlace = (ticket: string): StartPlace => ({ ticket, mode: 'worktree' });

export const useStartJira = (key: string, onStarted: (ticket: string) => void) => {
  const client = useQueryClient();
  const { asksFirst, isChecking, question } = useStartQuestion();
  const mutationKey = ['jira-start', key];
  const pending = useIsMutating({ mutationKey }) > 0;

  const start = useMutation({
    mutationKey,
    mutationFn: (vm: StartVm) =>
      call(conversations.jira[':key'].start.$post({ ...keyed(key), json: { vm } })),
    onError: (error) => toast.error(`Couldn't start ${key}`, { error }),
    onSuccess: (ticket) => {
      client.setQueryData<JiraIssueDetail>(issueOptions(key).queryKey, (issue) =>
        issue ? { ...issue, started: true } : issue,
      );
      void refreshDashboard(client);
      onStarted(ticket.key);
    },
  });

  const go = (vm: StartVm) => {
    if (client.isMutating({ mutationKey }) === 0) start.mutate(vm);
  };

  return {
    question,
    pending: pending || start.isPending || isChecking,
    start: async (picked?: StartVm) => {
      const runsIn = await client
        .query({ ...runsInOptions(ticketPlace(key)), retry: false })
        .catch(() => undefined);

      const asked = runsIn && asksFirst({ runsIn, picked, start: go });

      if (!asked) go(picked);
    },
  };
};
