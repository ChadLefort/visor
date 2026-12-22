export const VM_PROVIDER = 'claude-code';

export const NOT_IN_VM = 'VMs run only Claude Code’s models';

export const runsInVm = ({ provider }: { provider: string }) => provider === VM_PROVIDER;
