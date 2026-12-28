import { ownKey } from '@visor/shared/object-keys';
import { VmRequests, VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmCommand, VmRequest } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { commandError, failExec, readJsonInput } from '../cli/json-command';
import { findGitDir } from '../managed/git-dir';
import { removeRoutes } from '../managed/proxy/proxy';
import { giveRegistryLogins, registryLoginsOf } from '../managed/vms/registry-logins';
import { forgetSetup, madeForWorktree } from '../managed/vms/vm-workspace';
import {
  createVm,
  fetchClone,
  listVms,
  openPortRange,
  rebuildVm,
  removeVm,
  requireVm,
  restartVm,
  serveDesktop,
  startVm,
  stopVm,
  tellingWarnings,
  VmError,
  vmExec,
} from './devvm';

type Answered = Exclude<VmCommand, 'desktop' | 'exec'>;

const REQUESTS: { [C in VmCommand]: z.core.$ZodType<VmRequest<C>> } = VmRequests;

const tell = (warning: string) => process.stderr.write(`devvm: ${warning}\n`);

const run = tellingWarnings(tell);

const ANSWERS: { [C in Answered]: (input: VmRequest<C>) => Promise<unknown> } = {
  list: () => listVms(run),
  create: (input) => createVm(input, {}, run),
  start: ({ folder }) => startVm(folder, run),
  stop: ({ folder }) => stopVm(folder, run),
  restart: ({ folder }) => restartVm(folder, run),
  rebuild: async ({ folder, confirmed }) => {
    const { clone, name } = await requireVm(folder, run);

    if (!clone && !confirmed) {
      throw new VmError(
        `If ${name}'s image has changed, rebuilding it deletes Docker's images, containers and volumes in it, and programs installed outside its home folder. The project's files and the VM's home folder stay. Add "confirmed":true to go ahead.`,
      );
    }

    if (!clone && (await findGitDir(folder))) await forgetSetup(folder);

    return rebuildVm(folder, run);
  },
  remove: async ({ folder }) => {
    const repository = await findGitDir(folder);
    const savesHistory = !repository || !(await madeForWorktree(folder));
    const removed = await removeVm(folder, { savesHistory }, run);

    if (repository) await removeRoutes(folder);

    return removed;
  },
  fetch: ({ folder }) => fetchClone(folder, run),
  ports: ({ folder, portRange }) => openPortRange(folder, portRange, run),
  logins: async ({ folder }) => {
    for (const refused of await giveRegistryLogins(folder, await registryLoginsOf(folder), run)) {
      tell(refused);
    }

    return { given: true };
  },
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

    const { exitCode } = await vmExec(
      folder,
      cwd,
      argv,
      { shared: true, detached },
      detached ? run : undefined,
    );

    return VmResults.exec.parse(exitCode);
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
