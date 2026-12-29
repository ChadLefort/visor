import { RemovedSchema } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import type { Vm } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { findVm } from '~/server/vms/vm-cli';
import type { listVms } from '~/server/vms/vm-cli';

import type { VmChatList } from './chat-list';
import type { VmFiles } from './files';
import { forgetRemoved } from './follow';
import { passToVm } from './forward';
import type { Guest } from './guest';
import type { Guests } from './guests';
import type { MadeWorktree, MadeWorktrees } from './made-worktrees';
import { hasPassword } from './passwords';
import type { ReadUsage } from './shown-here';
import type { VmChatStarts } from './start';
import { refuseUnsaved } from './unsaved';
import { requireCommitted } from './worktree';
import type { retireVmWorktree } from './worktree';

type Options = {
  profile: string;
  list: VmChatList;
  guests: Pick<Guests, 'to'>;
  made: MadeWorktrees;
  usage: ReadUsage;
  files: VmFiles;
  vms: typeof listVms;
  starts: Pick<VmChatStarts, 'startingIn' | 'settled' | 'drop'>;
  usedHere: () => Promise<readonly string[]>;
  retireWorktree: typeof retireVmWorktree;
  bringLast: (key: string) => Promise<string[]>;
};

const deletedBy = ({ name, folder, clone, missing }: Vm) => {
  if (!missing) return `devvm rm in ${folder}`;

  return `devvm rm ${clone ? '--no-clone-check ' : ''}${name} in a terminal`;
};

const staying = (why: string, command: string, cause?: unknown) =>
  new RequestError(
    'unavailable',
    `${why} The chat stays, because its VM can hold work that isn’t saved anywhere else. Try again once the VM works, or run ${command} to delete it, then remove the chat.`,
    { cause },
  );

const reach = async (
  { profile, vms, guests }: Pick<Options, 'profile' | 'vms' | 'guests'>,
  vm: string,
) => {
  let found: Vm | undefined;

  try {
    found = await findVm(vm, vms);

    if (!found) return { locked: false };

    if (!(await hasPassword(profile, found))) return { locked: true };

    return { found, locked: false, guest: await guests.to(vm, { wakes: true }) };
  } catch (error) {
    throw staying(
      error instanceof RequestError ? error.message : 'Visor couldn’t reach this chat’s VM.',
      found ? deletedBy(found) : `devvm rm in ${vm}`,
      error,
    );
  }
};

const refuseLoss = (guest: Guest, vm: Vm, chats: readonly Ticket[]) => {
  const { folder, missing } = vm;

  if (missing) {
    throw staying(`${folder} isn’t there, so its VM’s commits can’t come back.`, deletedBy(vm));
  }

  return refuseUnsaved(guest, { folder, chats, leavesCopy: false });
};

export const createVmChatRemoval = ({
  profile,
  list,
  guests,
  made,
  usage,
  files,
  vms,
  starts,
  usedHere,
  retireWorktree,
  bringLast,
}: Options) => {
  const retire = async (worktree: MadeWorktree, keepsWorktree: boolean) => {
    await made.forget(worktree.path);

    try {
      await retireWorktree(worktree, { keepsWorktree });

      return keepsWorktree ? ['Its worktree stays, because a chat on this computer uses it.'] : [];
    } catch (error) {
      return [
        `Its VM and worktree stay. ${error instanceof Error ? error.message : String(error)}`,
      ];
    }
  };

  const isLast = async (vm: string, key: string) =>
    !starts.startingIn(vm, key) && (await list.chatsIn(vm)).every((chat) => chat.key === key);

  const removeThere = async (guest: Guest, request: Request, key: string, vm: string) => {
    if (!(await list.get(key))) return Response.json({ ok: true, stayed: [] });

    return passToVm(guest, request, { usage, side: list.side(vm), files });
  };

  const remove = async (request: Request, key: string, vm: string | undefined) => {
    await starts.settled(key);

    const there = vm !== undefined && (await list.get(key))?.vm === vm;
    const worktree = (await made.all()).find(({ path }) => path === vm);

    if (!vm || !(there || (worktree?.used && (await isLast(vm, key))))) {
      await starts.drop(key);

      if (!(await list.get(key))) await list.forget([key]);

      return Response.json({ ok: true, stayed: [] });
    }

    const { found, guest, locked } = await reach({ profile, vms, guests }, vm);

    if (guest) await forgetRemoved(guest, list, await list.chatsIn(vm));

    const retiring = !locked && worktree && (await isLast(vm, key)) ? worktree : undefined;
    const keepsWorktree = (await usedHere()).some((path) => vmHolds(vm, path));

    if (retiring && found) await refuseLoss(guest, found, await list.chatsIn(vm));

    if (retiring && !keepsWorktree) await requireCommitted(vm);

    const left = guest ? await bringLast(key) : [];

    const removed = guest
      ? await removeThere(guest, request, key, vm)
      : Response.json({ ok: true, stayed: [] });

    if (!removed.ok) return removed;

    const { stayed } = z.parse(RemovedSchema, await removed.json());

    stayed.push(...left);

    await list.forget([key]);
    await starts.drop(key);

    if (retiring && (await isLast(vm, key))) {
      stayed.push(...(await retire(retiring, keepsWorktree)));
    }

    if (locked) {
      stayed.push(
        `Its VM stays, because Visor no longer has the password to look for unsaved work there. Run devvm rm in ${vm} to delete it.`,
      );
    }

    return Response.json({ ok: true, stayed });
  };

  const turns = new Map<string, Promise<unknown>>();

  return (request: Request, key: string, vm: string | undefined) => {
    const turn = vm ?? key;
    const removing = (turns.get(turn) ?? Promise.resolve()).then(() => remove(request, key, vm));

    turns.set(
      turn,
      removing.catch(() => undefined),
    );

    return removing;
  };
};
