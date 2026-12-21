import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';

export const vmSshCommand = (vmName: string) =>
  `exec ssh -F ${singleQuote(devvmSshConfig())} ${singleQuote(vmName)}`;
