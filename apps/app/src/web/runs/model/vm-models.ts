import type { Unavailable } from '@visor/shared/models/model-availability';
import type { ModelOption } from '@visor/shared/models/model-options';
import { refusalInVm, runsInVm } from '@visor/shared/vms/vm-models';

type Offered = { models: ModelOption[]; hidden?: ModelOption[] };

export const offeredModels = (
  { models, hidden = [] }: Offered = { models: [] },
  inVm: boolean,
): Required<Offered> =>
  inVm ? { models: models.filter(runsInVm), hidden: hidden.filter(runsInVm) } : { models, hidden };

export const refusedInVm = (
  model: { provider: string; notInVm?: boolean } | null | undefined,
  inVm: boolean,
): Unavailable | undefined => {
  const reason = inVm && model ? refusalInVm(model) : undefined;

  return reason ? { kind: 'missing', reason } : undefined;
};
