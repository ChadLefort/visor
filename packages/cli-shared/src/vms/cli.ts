import { ownKey } from '@visor/shared/object-keys';
import { VmRequests, VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmCommand } from '@visor/shared/vms/vm-protocol';

import { readJsonInput } from '../cli/json-input';
import { errorMessage } from '../error-message';
import {
  createVm,
  fetchClone,
  listVms,
  rebuildVm,
  removeVm,
  restartVm,
  serveDesktop,
  startVm,
  stopVm,
  vmExec,
} from './devvm';

const runVmCommand = async (command: VmCommand, input: unknown) => {
  switch (command) {
    case 'list':
      return listVms();
    case 'create': {
      const { folder, ...options } = VmRequests.create.parse(input);

      return createVm(folder, options);
    }
    case 'start':
      return startVm(VmRequests.start.parse(input).folder);
    case 'stop':
      return stopVm(VmRequests.stop.parse(input).folder);
    case 'restart':
      return restartVm(VmRequests.restart.parse(input).folder);
    case 'rebuild':
      return rebuildVm(VmRequests.rebuild.parse(input).folder);
    case 'remove':
      return removeVm(VmRequests.remove.parse(input).folder);
    case 'fetch':
      return fetchClone(VmRequests.fetch.parse(input).folder);
    case 'desktop':
      throw new Error('A desktop serves until it stops, so it has no single result.');
    case 'exec': {
      const { folder, cwd, argv, detached } = VmRequests.exec.parse(input);

      return (await vmExec(folder, cwd, argv, { detached })).exitCode;
    }
  }
};

export const runVm = async (args: string[]) => {
  const command = args[0] === undefined ? undefined : ownKey(VmRequests, args[0]);

  try {
    const inline =
      (command === 'exec' || command === 'desktop') && args.length === 2 ? args[1] : undefined;

    if (!command || (args.length !== 1 && inline === undefined)) {
      throw new Error(`Usage: vm <${Object.keys(VmRequests).join('|')}>`);
    }

    const input = inline === undefined ? await readJsonInput() : (JSON.parse(inline) as unknown);

    if (command === 'desktop') {
      return await serveDesktop(VmRequests.desktop.parse(input).folder, (desktop) => {
        process.stdout.write(`${JSON.stringify({ ok: true, result: desktop })}\n`);
      });
    }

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
