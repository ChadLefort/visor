import { useMutation, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';

import { refreshGit } from '~/web/git/git-api';

import { vms } from './hooks';

export const useBringBack = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (folder: string) => call(vms['bring-back'].$post({ json: { folder } })),
    onSuccess: ({ message, detail }) => toast.success(message, { detail }),
    onError: (error) => toast.error("Couldn't bring the commits back", { error }),
    onSettled: (_brought, _error, folder) => refreshGit(client, { folder }),
  });
};
