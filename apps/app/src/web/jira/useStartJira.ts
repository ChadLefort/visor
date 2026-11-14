import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceRuntime } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import { useState } from 'react';

import { conversations, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';

/** Starts the staged workflow on an assigned issue, once however many places offer it. */
export const useStartJira = (key: string, onStarted: (ticket: string) => void) => {
  const client = useQueryClient();
  const [workspaceRuntime, setWorkspaceRuntime] = useState<WorkspaceRuntime>('host');
  const mutationKey = ['jira-start', key];
  const pending = useIsMutating({ mutationKey }) > 0;

  const start = useMutation({
    mutationKey,
    retry: false,
    mutationFn: () =>
      call(conversations.jira[':key'].start.$post({ ...keyed(key), json: { workspaceRuntime } })),
    // No Try again: starting is work, and the Start control is still there for another go.
    onError: (error) => toast.error(`Couldn't start ${key}`, { error }),
    onSuccess: (ticket) => {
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
