import type { VmSetupStep } from './vm-protocol';

export const VM_SETUP_WORDS: Record<VmSetupStep, string> = {
  making:
    'Making a VM. This takes a minute or two, or up to 20 minutes the first time, while devvm builds its image.',
  packages: 'Installing the project’s packages in the VM.',
  services: 'Starting the project’s databases and other services in the VM.',
  data: 'Filling the project’s database. This happens once for each VM.',
  getting: 'Getting Visor’s copy for VMs. This happens once for each version of Visor.',
  installing: 'Copying Visor into the VM. This happens once, and again after Visor updates.',
  starting: 'Connecting to the VM.',
};
