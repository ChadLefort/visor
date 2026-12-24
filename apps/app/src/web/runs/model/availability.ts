import { useMutation, useQueryClient } from '@tanstack/react-query';
import { unavailableModel } from '@visor/shared/models/model-availability';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '~/server/models/route';
import { useDashboardPart } from '~/web/data/dashboard';
import { MODEL_CATALOGS_KEY } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';

const api = hc<ModelsApp>('/api');

export type ChosenModel = { provider: string; modelId: string };

export const useModelMarks = () =>
  useDashboardPart((dashboard) => dashboard.modelAvailability?.marks).data;

export const useUnavailable = (model: ChosenModel | undefined, runnable?: readonly string[]) => {
  const marks = useModelMarks();

  return { marks, unavailable: unavailableModel(model, marks, runnable) };
};

export const useRetryModel = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: ['model-retry'],
    retry: false,
    mutationFn: (model: ChosenModel) => call(api.models.retry.$post({ json: model })),
    onSuccess: async () => {
      await refreshDashboard(client);
      void client.invalidateQueries({ queryKey: MODEL_CATALOGS_KEY });
    },
  });
};
