import { useIsMutating } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { cronRunFailed, cronRunLabel } from '@visor/shared/crons/crons';
import type { Cron, CronEdit, CronInput } from '@visor/shared/crons/crons';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { CronsApp } from '~/server/crons/route';
import { BOT_KEY } from '~/web/bot/overview/overview-hooks';
import { refreshPlanned, useDashboardWrite } from '~/web/data/dashboard-write';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { confirmInto, useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

type CronCommand =
  | { action: 'create'; input: CronInput }
  | { action: 'edit'; id: string; input: CronEdit }
  | { action: 'delete'; id: string };

const crons = hc<CronsApp>('/api').crons;

const runCommand = async (command: CronCommand): Promise<Cron | { deleted: boolean }> => {
  switch (command.action) {
    case 'create':
      return call(crons.$post({ json: command.input }));
    case 'edit':
      return call(crons[':id'].edit.$post({ param: { id: command.id }, json: command.input }));
    case 'delete':
      return call(crons[':id'].delete.$post({ param: { id: command.id } }));
  }
};

const refreshCrons = (client: QueryClient) => {
  void client.invalidateQueries({ queryKey: BOT_KEY });

  return refreshPlanned(client);
};

export const useCronAction = () =>
  useDashboardWrite({ mutationFn: runCommand, refresh: refreshCrons });

export const useRunCron = ({ id, name }: Cron) => {
  const [, select] = useSelectedTicket();
  const mutationKey = ['cron-run', id];
  const starting = useIsMutating({ mutationKey }) > 0;

  const { mutate } = useDashboardWrite({
    mutationKey,
    mutationFn: () => call(crons[':id'].run.$post({ param: { id } })),
    refresh: refreshCrons,
    onSuccess: ({ runs: [run] }) => {
      if (!run) return;

      const { chat } = run;

      if (run.status !== 'started' || !chat) {
        const tell = cronRunFailed(run) ? toast.error : toast.info;

        tell(`${name}: ${cronRunLabel(run)}`, { detail: run.error });

        return;
      }

      toast.success(`${name} started`, {
        detail: run.error,
        action: { label: 'Open chat', onPress: () => select(chat) },
      });
    },
    onError: (error) => toast.error(`Couldn't run ${name}`, { error }),
  });

  return { run: () => mutate(), starting };
};

const EnabledChangeSchema = z.object({ id: z.string(), name: z.string(), enabled: z.boolean() });

type EnabledChange = z.infer<typeof EnabledChangeSchema>;

const showEnabled = (cron: Cron, { enabled }: EnabledChange): Cron => {
  const next = { ...cron, enabled };

  if (!enabled) delete next.nextRunAt;

  return next;
};

export const useCronEnabled = (reported: Cron) => {
  const { id, name } = reported;

  const { pending, push } = useOptimisticChanges({
    mutationKey: ['cron-enabled', id],
    schema: EnabledChangeSchema,
    send: ({ enabled }: EnabledChange) =>
      call(crons[':id'].enabled.$post({ param: { id }, json: { enabled } })),
    confirm: (client, _change, cron) =>
      confirmInto<Dashboard>(client, DASHBOARD_KEY, (dashboard) => ({
        ...dashboard,
        crons: dashboard.crons?.map((item) => (item.id === id ? cron : item)),
      })),
    failed: ({ enabled }) => `turn ${name} ${enabled ? 'on' : 'off'}`,
    retry: true,
    refresh: refreshCrons,
  });

  return {
    cron: pending.reduce(showEnabled, reported),
    setEnabled: (enabled: boolean) => push({ id, name, enabled }),
  };
};
