import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';

const shellIn = (directory: string) =>
  singleQuote(`cd ${singleQuote(directory)}; exec "$SHELL" -l`);

export const vmSshCommand = (vmName: string, directory?: string) => {
  const command = `exec ssh -F ${singleQuote(devvmSshConfig())} ${singleQuote(vmName)}`;

  return directory ? `${command} -t ${shellIn(directory)}` : command;
};
