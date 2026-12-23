import { RequestError } from '@visor/shared/responses';
import type { VmSetupStep } from '@visor/shared/vms/vm-protocol';

import { lastWords } from '~/server/vms/last-words';

const FAILED: Record<Exclude<VmSetupStep, 'getting'>, { what: string; next: string }> = {
  making: {
    what: 'Making the VM failed',
    next: 'Check that devvm can make a VM on this computer, then try again.',
  },
  packages: {
    what: 'Installing the project’s packages in the VM failed',
    next: 'Check that the project’s packages install, then try again.',
  },
  services: {
    what: 'Starting the project’s databases and other services in the VM failed',
    next: 'Check that the project’s services start, then try again.',
  },
  data: {
    what: 'Filling the project’s database in the VM failed',
    next: 'Check the project’s database setup, then try again.',
  },
  installing: {
    what: 'Copying Visor into the VM failed',
    next: 'Check that the VM has free disk space, then try again.',
  },
  starting: {
    what: 'Starting Visor in the VM failed',
    next: 'Run devvm stop in the VM’s folder, then try again.',
  },
};

const saysEnough = (error: unknown) =>
  error instanceof RequestError && (error.code === 'vm-stopped' || error.code === 'not-found');

export const setupFailure = (step: VmSetupStep | undefined, error: unknown) => {
  if (!step || step === 'getting' || saysEnough(error)) return error;

  const { what, next } = FAILED[step];
  const said = lastWords(error instanceof Error ? error.message : String(error));

  return new RequestError(
    error instanceof RequestError ? error.code : 'unavailable',
    `${what}${said ? `: ${said}` : '.'} ${next}`,
    { cause: error },
  );
};
