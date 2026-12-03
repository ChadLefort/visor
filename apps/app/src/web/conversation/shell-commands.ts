import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ShellCommandInput } from '@visor/shared/terminal/shell-command';
import { call } from '@visor/ui/api';
import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';

const useRunShell = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (json: ShellCommandInput) =>
      call(conversation.shell.$post({ ...keyed(key), json })),
    onSettled: () => void refreshDashboard(client, { conversation: key, streamed: true }),
  });
};

export const useStopShell = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (requestId: string) =>
      call(conversation.shell.stop.$post({ ...keyed(key), json: { requestId } })),
    onSettled: () => void refreshDashboard(client, { conversation: key, streamed: true }),
  });
};

export const useShellDraft = (
  key: string,
  authenticated: boolean,
  setContent: Dispatch<SetStateAction<string>>,
) => {
  const [shellMode, setShellMode] = useState<'shared' | 'private' | null>(null);
  const shell = useRunShell(key);

  const runShell = (command: string, shared: boolean) => {
    if (!authenticated || !command.trim() || shell.isPending) return;

    const previous = shell.variables;

    const requestId =
      shell.isError && previous?.command === command && previous.shared === shared
        ? previous.requestId
        : crypto.randomUUID();

    shell.mutate(
      { command, shared, requestId },
      {
        onSuccess: () => {
          setContent((current) => (current === command ? '' : current));
          setShellMode(null);
        },
      },
    );
  };

  return { shellMode, setShellMode, shell, runShell };
};
