import { useMutation, useQueryClient } from '@tanstack/react-query';
import { markFor, missingReason, type ModelMark } from '@visor/shared/models/model-availability';
import { modelReference } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '~/server/models/route';
import { useDashboardPart } from '~/web/data/dashboard';
import { refreshDashboard } from '~/web/data/update-dashboard';

const api = hc<ModelsApp>('/api');

/** Why a chosen model can't run: refused by its provider, or not in the catalog here. */
export type Unavailable = Pick<ModelMark, 'kind' | 'reason'>;

export type ChosenModel = { provider: string; modelId: string };

/** The models Visor knows can't run, from the dashboard. */
export const useModelMarks = () =>
  useDashboardPart((dashboard) => dashboard.modelAvailability?.marks).data;

/**
 * Whether a chosen model can't run: its provider refused it, or it isn't among the models the server
 * says have a working login here. That list comes before the picker's own filter, so a model the
 * picker leaves out is only "Not listed", never unavailable.
 */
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

/** The marks, and whether a chosen model can't run, for a field that shows both. */
export const useUnavailable = (model: ChosenModel | undefined, runnable?: readonly string[]) => {
  const marks = useModelMarks();

  return { marks, unavailable: unavailableModel(model, marks, runnable) };
};

/** Clears a refusal the owner thinks is over, so the next run tries the model again. */
export const useRetryModel = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: ['model-retry'],
    retry: false,
    mutationFn: (model: ChosenModel) => call(api.models.retry.$post({ json: model })),
    onSuccess: async () => {
      await refreshDashboard(client);
      void client.invalidateQueries({ queryKey: ['models'] });
    },
  });
};
