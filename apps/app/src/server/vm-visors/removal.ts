import { RemovedSchema } from '@visor/shared/chats/chats';
import { RequestError } from '@visor/shared/responses';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import * as z from 'zod/mini';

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
import { requireCommitted } from './worktree';
import type { retireVmWorktree } from './worktree';

const ChangesSchema = z.array(z.object({ path: z.string() }));
const ChangedSchema = z.object({ staged: ChangesSchema, unstaged: ChangesSchema });

type Options = {
  profile: string;
  list: VmChatList;
  guests: Guests;
  made: MadeWorktrees;
  usage: ReadUsage;
  files: VmFiles;
  vms: typeof listVms;
  starts: Pick<VmChatStarts, 'startingIn' | 'settled' | 'drop'>;
  usedHere: () => Promise<readonly string[]>;
  retireWorktree: typeof retireVmWorktree;
};

const unreachable = (vm: string, error: unknown) =>
  new RequestError(
    'unavailable',
    `${error instanceof RequestError ? error.message : 'Visor couldn’t reach this chat’s VM.'} The chat stays, because its VM can hold work that isn’t saved anywhere else. Try again once the VM works, or run devvm rm in ${vm} to delete it, then remove the chat.`,
    { cause: error },
  );

const reach = async (
  { profile, vms, guests }: Pick<Options, 'profile' | 'vms' | 'guests'>,
  vm: string,
) => {
  try {
    const found = (await vms()).find(({ folder }) => folder === vm);

    if (!found) return { locked: false };

    if (!(await hasPassword(profile, found))) return { locked: true };

    return { locked: false, guest: await guests.to(vm, { wakes: true }) };
  } catch (error) {
    throw unreachable(vm, error);
  }
};

const refuseUnsaved = async (guest: Guest, { path }: MadeWorktree) => {
  const status = await guest.request(`/api/git/status?${new URLSearchParams({ folder: path })}`);
  const { staged, unstaged } = z.parse(ChangedSchema, await status.json());
  const files = new Set([...staged, ...unstaged].map((change) => change.path)).size;

  if (!files) return;

  throw new RequestError(
    'invalid-request',
    `Removing this chat deletes its VM, where ${files === 1 ? '1 changed file isn’t' : `${files} changed files aren’t`} committed. Commit or discard ${files === 1 ? 'it' : 'them'} first.`,
  );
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

      return Response.json({ ok: true, stayed: [] });
    }

    const { guest, locked } = await reach({ profile, vms, guests }, vm);

    if (guest) await forgetRemoved(guest, list, await list.chatsIn(vm));

    const retiring = !locked && worktree && (await isLast(vm, key)) ? worktree : undefined;
    const keepsWorktree = (await usedHere()).some((path) => vmHolds(vm, path));

    if (retiring && guest) await refuseUnsaved(guest, retiring);

    if (retiring && !keepsWorktree) await requireCommitted(vm);

    const removed = guest
      ? await removeThere(guest, request, key, vm)
      : Response.json({ ok: true, stayed: [] });

    if (!removed.ok) return removed;

    const { stayed } = z.parse(RemovedSchema, await removed.json());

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
