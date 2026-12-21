import { RequestError } from '@visor/shared/responses';
import { VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmNetwork } from '@visor/shared/vms/vm-protocol';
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

const call = async (command: 'list' | 'create' | 'stop', input: object, timeout = TIMEOUT_MS) => {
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
  VmResults.create.parse(await call('create', { folder, network }, CREATE_TIMEOUT_MS));

export const vmsAvailable = () =>
  listVms().then(
    () => true,
    () => false,
  );
