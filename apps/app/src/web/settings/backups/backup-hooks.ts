import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { BackupSettings, BackupsView } from '@visor/shared/backups';
import { ApiError, call, errorText } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { BackupsApp } from '@/server/backups/route';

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

const RECONNECT_MS = 90_000;
const READ_EVERY_MS = 1500;

/**
 * Reads the backups until a new start answers. A read that fails is the restart in progress; a
 * refused sign-in is a start that answered too, after a restore took sign-ins back.
 */
const reconnect = async (client: QueryClient, bootId: string) => {
  const deadline = Date.now() + RECONNECT_MS;
  let last: unknown;

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, READ_EVERY_MS));

    try {
      const view = await client.fetchQuery({ ...backupsOptions, staleTime: 0 });

      if (view.bootId !== bootId && !view.restarting) return;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;

      last = error;
    }
  }

  throw new Error(
    `Visor didn't come back within 90 seconds. Check it's running.${last ? ` Last read: ${errorText(last)}` : ''}`,
  );
};

type Restart = { bootId: string; restore?: string };

/** Asks for a backup or a restore, which Visor makes as it restarts, then waits for it back. */
export const useBackupRestart = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: async ({ bootId, restore }: Restart) => {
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

      await reconnect(client, bootId);
    },
    // A restore changes nearly everything, so every read starts again.
    onSettled: () => client.invalidateQueries(),
  });
};
