import { ownKey } from '@visor/shared/object-keys';
import { VmRequests, VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmCommand, VmRequest } from '@visor/shared/vms/vm-protocol';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import * as z from 'zod/mini';

import { commandError, failExec, readJsonInput } from '../cli/json-command';
import { findGitDir } from '../managed/git-dir';
import { removeRoutes } from '../managed/proxy/proxy';
import { giveRegistryLogins, registryLoginsOf } from '../managed/vms/registry-logins';
import { createVmOf, forgetLostSetup, markSetup, removeVmOf } from '../managed/vms/vm-workspace';
import {
  allowHost,
  blockedHosts,
  fetchClone,
  listVms,
  openPortRange,
  rebuildVm,
  requireVm,
  restartVm,
  sendToClone,
  serveDesktop,
  startVm,
  stopVm,
  tellingWarnings,
  VmError,
  vmExec,
  warn,
} from './devvm';

type Answered = Exclude<VmCommand, 'desktop' | 'exec'>;

const REQUESTS: { [C in VmCommand]: z.core.$ZodType<VmRequest<C>> } = VmRequests;

const run = tellingWarnings(warn);

const giveLogins = async (folder: string, renews = false) => {
  const logins = await registryLoginsOf(folder);

  for (const refused of await giveRegistryLogins(folder, logins, { renews }, run)) warn(refused);
};

const ANSWERS: { [C in Answered]: (input: VmRequest<C>) => Promise<unknown> } = {
  list: (asked) => listVms(run, asked),
  create: async (input) => {
    const made = await createVmOf(input, run);

    await giveLogins(made.folder).catch((error: unknown) => {
      warn(`Couldn't give the VM your registry logins: ${String(error)}`);
    });

    return made;
  },
  start: ({ folder }) => startVm(folder, run),
  stop: ({ folder }) => stopVm(folder, run),
  restart: ({ folder }) => restartVm(folder, run),
  rebuild: async ({ folder, confirmed }) => {
    const { clone } = await requireVm(folder, run);

    if (!clone && !confirmed) {
      throw new VmError(
        `${VM_WORDS.rebuild.goes} ${VM_WORDS.rebuild.stays} To go ahead, update the Visor app you pressed Rebuild in, then press it again. In a terminal, add "confirmed":true.`,
      );
    }

    const mayBeSetUp = !clone && (await findGitDir(folder)) !== undefined;

    if (mayBeSetUp) await markSetup(folder);

    const rebuilt = await rebuildVm(folder, run);

    if (mayBeSetUp) await forgetLostSetup(folder);

    return rebuilt;
  },
  remove: async ({ folder }) => {
    const removed = await removeVmOf(folder, run);

    if (await findGitDir(folder)) await removeRoutes(folder);

    return removed;
  },
  fetch: ({ folder }) => fetchClone(folder, run),
  ports: ({ folder, portRange }) => openPortRange(folder, portRange, run),
  logins: async ({ folder, renews }) => {
    await giveLogins(folder, renews && !(await requireVm(folder, run)).clone);

    return { given: true };
  },
  blocked: ({ folder }) => blockedHosts(folder, run),
  allow: ({ folder, ...host }) => allowHost(folder, host, run),
  send: (input) => sendToClone(input, run),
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
