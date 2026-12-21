import { ownKey } from '@visor/shared/object-keys';
import { VmRequests, VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmCommand } from '@visor/shared/vms/vm-protocol';

import { readJsonInput } from '../cli/json-input';
import { errorMessage } from '../error-message';
import { createVm, listVms, stopVm, vmExec } from './devvm';

const runVmCommand = async (command: VmCommand, input: unknown) => {
  switch (command) {
    case 'list':
      return listVms();
    case 'create': {
      const { folder, network } = VmRequests.create.parse(input);

      return createVm(folder, network);
    }
    case 'stop':
      return stopVm(VmRequests.stop.parse(input).folder);
    case 'exec': {
      const { folder, cwd, argv } = VmRequests.exec.parse(input);

      return vmExec(folder, cwd, argv);
    }
  }
};

export const runVm = async (args: string[]) => {
  const command = args[0] === undefined ? undefined : ownKey(VmRequests, args[0]);

  try {
    if (!command || args.length !== 1) {
      throw new Error(`Usage: vm <${Object.keys(VmRequests).join('|')}>`);
    }

    const input = await readJsonInput();
    const result = VmResults[command].parse(await runVmCommand(command, input));

    if (command === 'exec') return Number(result);

    process.stdout.write(`${JSON.stringify({ ok: true, result })}\n`);

    return 0;
  } catch (error) {
    if (command === 'exec') {
      process.stderr.write(`${errorMessage(error).replaceAll(/[\r\n]+/g, ' ')}\n`);

      return 2;
    }

    process.stdout.write(`${JSON.stringify({ ok: false, error: errorMessage(error) })}\n`);

    return 1;
  }
};
