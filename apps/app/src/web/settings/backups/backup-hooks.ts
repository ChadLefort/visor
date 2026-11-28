import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BackupSettings, BackupsView } from '@visor/shared/backups';
import { ApiError, call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BackupsApp } from '~/server/backups/route';
import { waitForNewBoot } from '~/web/shared/reconnect';

const api = hc<BackupsApp>('/api');

const BACKUPS_KEY = ['backups'] as const;

const backupsOptions = queryOptions({
  queryKey: BACKUPS_KEY,
  queryFn: ({ signal }) => call(api.backups.$get(undefined, { init: { signal } })),
  retry: false,
});

export const useBackups = () => useQuery(backupsOptions);

const useBackupChange = <Input>(change: (input: Input) => Promise<BackupsView>) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: change,
    onSuccess: (view) => client.setQueryData(BACKUPS_KEY, view),
  });
};

export const useSetBackupSettings = () =>
  useBackupChange((settings: BackupSettings) =>
    call(api.backups.settings.$put({ json: settings })),
  );

export const useDeleteBackup = () =>
  useBackupChange((name: string) => call(api.backups[':name'].$delete({ param: { name } })));

type Ask = { bootId: string; restore?: string };

/** Asks for a backup, or a restore, which Visor makes as it restarts. */
export const useAskRestart = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: async ({ bootId, restore }: Ask) => {
      try {
        await call(
          restore
            ? api.backups[':name'].restore.$post({ param: { name: restore }, json: { bootId } })
            : api.backups.$post({ json: { bootId } }),
        );
      } catch (error) {
        // A dropped answer may have been accepted, so it's never sent twice; only a refusal stops.
        if (error instanceof ApiError) throw error;
      }
    },
    // A refusal can mean the page is out of date, like another start since it read.
    onError: () => client.invalidateQueries({ queryKey: BACKUPS_KEY }),
  });
};

/** Waits for the start after `bootId`, then reads everything again, as a restore changes it all. */
export const useReconnect = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (bootId: string) =>
      waitForNewBoot(
        () => client.fetchQuery({ ...backupsOptions, staleTime: 0 }),
        bootId,
        // The new start copies files before it serves, so it gets longer than a plain restart.
        {
          withinMs: 5 * 60_000,
          timeout:
            "Visor is still starting, or didn't come back. Check backend.log in ~/.config/visor.",
        },
      ),
    onSettled: () => client.invalidateQueries(),
  });
};
