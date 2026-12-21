import { RequestError } from '@visor/shared/responses';
import { VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmAction, VmCommand, VmNetwork } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { cliExecutable } from '~/server/cli/executable';
import { capture } from '~/server/processes/capture';
import { BACKEND_ONLY_ENVIRONMENT } from '~/server/processes/environment';

const ReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), result: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

// oxlint-disable-next-line visor/comments -- devvm builds its base image on first use
// Making a VM can build devvm's base image first, which takes many minutes the first time.
const CREATE_TIMEOUT_MS = 40 * 60_000;
const TIMEOUT_MS = 2 * 60_000;

const call = async (command: VmCommand, input: object, timeout = TIMEOUT_MS) => {
  const { stdout } = await capture([cliExecutable(), 'vm', command], {
    env: { ...process.env, ...BACKEND_ONLY_ENVIRONMENT },
    input: JSON.stringify(input),
    signal: AbortSignal.timeout(timeout),
  });

  const reply = ReplySchema.parse(JSON.parse(stdout.trim().split('\n').at(-1) || '{}'));

  if (!reply.ok) throw new RequestError('invalid-request', reply.error);

  return reply.result;
};

export const listVms = async () => VmResults.list.parse(await call('list', {}));

export const createVm = async (folder: string, network: VmNetwork) =>
  VmResults.create.parse(
    await call('create', { folder, network, clone: false }, CREATE_TIMEOUT_MS),
  );

const timeoutOf = (action: VmAction) => (action === 'rebuild' ? CREATE_TIMEOUT_MS : TIMEOUT_MS);

export const actOnVm = async (action: VmAction, folder: string) => {
  const result = await call(action, { folder }, timeoutOf(action));

  switch (action) {
    case 'start':
    case 'restart':
    case 'rebuild':
      return VmResults.start.parse(result);
    case 'stop':
      return VmResults.stop.parse(result);
    case 'remove':
      return VmResults.remove.parse(result);
    case 'fetch':
      return VmResults.fetch.parse(result);
  }
};

export const vmsAvailable = () =>
  listVms().then(
    () => true,
    () => false,
  );
