import type { ModelChoice } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { GEMINI_IN_VMS, NOT_IN_VM, runsInVm } from '@visor/shared/vms/vm-models';

export const requireVmModel = (model: ModelChoice | undefined) => {
  if (model && !runsInVm(model)) {
    throw new RequestError(
      'invalid-request',
      `${NOT_IN_VM}. ${GEMINI_IN_VMS} Pick another model, or run this on this computer.`,
    );
  }
};
