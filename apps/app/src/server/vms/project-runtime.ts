import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { runsOffHost } from '@visor/shared/chats/ticket';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { vmHolds } from '@visor/shared/vms/vm-holds';

import { projectVmOf } from '~/server/chats/projects';
import type { StoredItem } from '~/server/workflow/documents';

export type ItemRuntime = { workspaceRuntime: WorkspaceRuntime; vm?: string };

export const projectRuntime = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  project: string,
  folder = project,
): Promise<ItemRuntime> => {
  const vm = await projectVmOf(harness, root, context, project);

  if (!vm || !vmHolds(vm, folder)) return { workspaceRuntime: 'host' };

  return vm === folder ? { workspaceRuntime: 'vm' } : { workspaceRuntime: 'vm', vm };
};

/** Where work that `item` starts here in `project` runs: in a VM too when `item` runs in one. */
export const inheritedRuntime = (
  { workspaceRuntime, vm }: Pick<StoredItem, 'workspaceRuntime' | 'vm'>,
  project: string | undefined,
): Partial<ItemRuntime> =>
  project && workspaceRuntime && runsOffHost(workspaceRuntime)
    ? { workspaceRuntime, ...(vm && vmHolds(vm, project) ? { vm } : {}) }
    : {};

export const setRuntime = (item: StoredItem, { workspaceRuntime, vm }: ItemRuntime) => {
  item.workspaceRuntime = workspaceRuntime;

  if (vm) item.vm = vm;
  else delete item.vm;
};

export const followProject = (item: StoredItem, from: ItemRuntime, to: ItemRuntime) => {
  if ((item.workspaceRuntime ?? 'host') === from.workspaceRuntime && item.vm === from.vm) {
    setRuntime(item, to);
  }
};
