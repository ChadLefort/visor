import { ownKey } from '@visor/shared/object-keys';
import { VmRequests, VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmCommand, VmRequest } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { commandError, failExec, readJsonInput } from '../cli/json-command';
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

type Answered = Exclude<VmCommand, 'desktop' | 'exec'>;

const REQUESTS: { [C in VmCommand]: z.core.$ZodType<VmRequest<C>> } = VmRequests;

const ANSWERS: { [C in Answered]: (input: VmRequest<C>) => Promise<unknown> } = {
  list: () => listVms(),
  create: (input) => createVm(input),
  start: ({ folder }) => startVm(folder),
  stop: ({ folder }) => stopVm(folder),
  restart: ({ folder }) => restartVm(folder),
  rebuild: ({ folder }) => rebuildVm(folder),
  remove: ({ folder }) => removeVm(folder),
  fetch: ({ folder }) => fetchClone(folder),
};

const writeReply = (reply: { ok: true; result: unknown } | { ok: false; error: string }) =>
  process.stdout.write(`${JSON.stringify(reply)}\n`);

const answer = async <C extends Answered>(command: C, input: unknown) => {
  const result = await ANSWERS[command](z.parse(REQUESTS[command], input));

  writeReply({ ok: true, result: VmResults[command].parse(result) });

  return 0;
};

const execInVm = async (inline?: string) => {
  try {
    const { folder, cwd, argv, detached } = VmRequests.exec.parse(await readJsonInput(inline));

    return VmResults.exec.parse((await vmExec(folder, cwd, argv, { detached })).exitCode);
  } catch (error) {
    return failExec(error);
  }
};

export const runVm = async ([name = '', inline, ...rest]: string[]) => {
  const command = ownKey(VmRequests, name);

  if (command === 'exec') return execInVm(inline);

  try {
    if (!command || rest.length) {
      throw new Error(`Usage: vm <${Object.keys(VmRequests).join('|')}> [json]`);
    }

    const input = await readJsonInput(inline);

    if (command !== 'desktop') return await answer(command, input);

    return await serveDesktop(VmRequests.desktop.parse(input).folder, (desktop) =>
      writeReply({ ok: true, result: desktop }),
    );
  } catch (error) {
    writeReply({ ok: false, error: commandError(error) });

    return 1;
  }
};
