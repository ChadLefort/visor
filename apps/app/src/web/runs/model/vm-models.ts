import type { Unavailable } from '@visor/shared/models/model-availability';
import type { ModelOption } from '@visor/shared/models/model-options';
import { NOT_IN_VM, runsInVm } from '@visor/shared/vms/vm-models';

type Offered = { models: ModelOption[]; hidden?: ModelOption[] };

export const offeredModels = (
  { models, hidden = [] }: Offered = { models: [] },
  inVm: boolean,
): Required<Offered> =>
  inVm ? { models: models.filter(runsInVm), hidden: hidden.filter(runsInVm) } : { models, hidden };

export const refusedInVm = (
  model: { provider: string } | null | undefined,
  inVm: boolean,
): Unavailable | undefined =>
  inVm && model && !runsInVm(model) ? { kind: 'missing', reason: NOT_IN_VM } : undefined;
