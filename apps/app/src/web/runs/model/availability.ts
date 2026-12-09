import { useMutation, useQueryClient } from '@tanstack/react-query';
import { markFor, missingReason } from '@visor/shared/models/model-availability';
import type { ModelMark } from '@visor/shared/models/model-availability';
import { modelReference } from '@visor/shared/models/model-options';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '~/server/models/route';
import { useDashboardPart } from '~/web/data/dashboard';
import { MODEL_CATALOGS_KEY } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';

const api = hc<ModelsApp>('/api');

export type Unavailable = Pick<ModelMark, 'kind' | 'reason'>;

export type ChosenModel = { provider: string; modelId: string };

export const useModelMarks = () =>
  useDashboardPart((dashboard) => dashboard.modelAvailability?.marks).data;

/** That list comes before the picker's own filter, so a model the picker leaves out is only "Not listed", never unavailable. */
export const unavailableModel = (
  model: ChosenModel | undefined,
  marks: readonly ModelMark[] | undefined,
  runnable?: readonly string[],
): Unavailable | undefined => {
  if (!model) return undefined;

  const mark = markFor(marks, model);

  if (mark?.kind === 'refused') return { kind: mark.kind, reason: mark.reason };

  return runnable && !runnable.includes(modelReference(model.provider, model.modelId))
    ? { kind: 'missing', reason: missingReason(model.provider) }
    : undefined;
};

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
