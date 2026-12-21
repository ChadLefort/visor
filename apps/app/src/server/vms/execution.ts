import { realpath } from 'node:fs/promises';

import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { contains } from '@visor/shared/profile/paths.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';
import { VmRequests } from '@visor/shared/vms/vm-protocol';

import { cliExecutable } from '~/server/cli/executable';

export const vmExecution = async (execution: BashExecution, folder: string) => {
  const directory = await realpath(execution.cwd).catch(() => execution.cwd);
  const root = await realpath(folder).catch(() => folder);

  const input = JSON.stringify(
    VmRequests.exec.parse({
      folder,
      cwd: contains(root, directory) ? directory : root,
      argv: ['bash', '-lc', execution.command],
    }),
  );

  execution.command = `printf '%s' ${singleQuote(input)} | exec ${singleQuote(cliExecutable())} vm exec`;
};
