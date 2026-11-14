import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Cron, CronEdit, CronInput } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { CronsApp } from '@/server/crons/route';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { writeAction } from '@/web/data/write-action';
import { invalidatePlanning } from '@/web/planning/queries';
import { confirmInto, useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

type CronCommand =
  | { action: 'create'; input: CronInput }
  | { action: 'edit'; id: string; input: CronEdit }
  | { action: 'run'; id: string }
  | { action: 'delete'; id: string };

const crons = hc<CronsApp>('/api').crons;

const runCommand = async (command: CronCommand): Promise<Cron | { deleted: boolean }> => {
  switch (command.action) {
    case 'create':
      return call(crons.$post({ json: command.input }));
    case 'edit':
      return call(crons[':id'].edit.$post({ param: { id: command.id }, json: command.input }));
    case 'run':
      return call(crons[':id'].run.$post({ param: { id: command.id } }));
    case 'delete':
      return call(crons[':id'].delete.$post({ param: { id: command.id } }));
  }
};

export const useCronAction = () => {
  const client = useQueryClient();

  const mutation = useMutation({
    retry: false,
    mutationFn: runCommand,
    onSettled: () => {
      void refreshDashboard(client, { streamed: true });

      return invalidatePlanning(client);
    },
  });

  return { ...mutation, pending: mutation.isPending, submit: writeAction(mutation.mutateAsync) };
};

/** A cron turned on or off, with its name to say which if that fails. */
const EnabledChangeSchema = z.object({ id: z.string(), name: z.string(), enabled: z.boolean() });

type EnabledChange = z.infer<typeof EnabledChangeSchema>;

/**
 * The switch until the backend answers. Off shows as off at once; when it runs next is the backend's
 * to say, so turned on it reads as the backend last said until it answers.
 */
const showEnabled = (cron: Cron, { enabled }: EnabledChange): Cron => {
  const next = { ...cron, enabled };

  if (!enabled) delete next.nextRunAt;

  return next;
};

/** Turns a cron on or off at once, and back if the backend refuses. */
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
    refresh: (client) => {
      void refreshDashboard(client, { streamed: true });

      return invalidatePlanning(client);
    },
  });

  return {
    cron: pending.reduce(showEnabled, reported),
    setEnabled: (enabled: boolean) => push({ id, name, enabled }),
  };
};
