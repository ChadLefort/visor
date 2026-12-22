import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import type { StartRuntime } from '@visor/shared/chats/workspace-runtimes';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { useState } from 'react';

import { conversations, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

import { issueOptions } from './queries';

export const useStartJira = (key: string, onStarted: (ticket: string) => void) => {
  const client = useQueryClient();
  const [workspaceRuntime, setWorkspaceRuntime] = useState<StartRuntime>('project');
  const mutationKey = ['jira-start', key];
  const pending = useIsMutating({ mutationKey }) > 0;

  const start = useMutation({
    mutationKey,
    mutationFn: () =>
      call(
        conversations.jira[':key'].start.$post({
          ...keyed(key),
          json: workspaceRuntime === 'project' ? {} : { workspaceRuntime },
        }),
      ),
    // No Try again: starting is work, and the Start control is still there for another go.
    onError: (error) => toast.error(`Couldn't start ${key}`, { error }),
    onSuccess: (ticket) => {
      client.setQueryData<JiraIssueDetail>(issueOptions(key).queryKey, (issue) =>
        issue ? { ...issue, started: true } : issue,
      );
      // A new item opens at once, so the sidebar reads it now rather than at the next tick.
      void refreshDashboard(client);
      onStarted(ticket.key);
    },
  });

  return {
    workspaceRuntime,
    setWorkspaceRuntime,
    pending: pending || start.isPending,
    start: () => {
      if (client.isMutating({ mutationKey }) === 0) start.mutate();
    },
  };
};
