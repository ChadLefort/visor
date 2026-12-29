import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { hasStages, runsOffHost } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { VM_WORDS } from '@visor/shared/vms/vm-words';

import { projectVmOf } from '~/server/chats/projects';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { BoardDoc, ItemDoc, requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

type Placed = Pick<StoredItem, 'workspaceRuntime'> | null | undefined;

export const OLD_VM_WORK = `Visor no longer runs this in its old VM, so press “${VM_WORDS.carryOnHere}” in its details, or remove it and start it again.`;

export const waitsForPlace = (item: Placed) => runsOffHost(item?.workspaceRuntime);

export const requireRunsHere = (item: Placed) => {
  if (waitsForPlace(item)) throw new RequestError('stale', OLD_VM_WORK);
};

export const requireProjectHere = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  project: string,
) => {
  if (await projectVmOf(harness, root, context, project)) {
    throw new RequestError(
      'invalid-request',
      `${project} runs in a VM, and this would run on your computer. Start it from that project in Visor instead.`,
    );
  }
};

export const holdOldVmWork = async ({ harness, root, context }: FeatureContext) => {
  const { tickets = {} } = (await harness().snapshot(BoardDoc, root().id, context)) ?? {};

  for (const id of Object.values(tickets)) {
    const item = (await harness().snapshot(ItemDoc, id, context))?.item;

    if (item?.status !== 'running' || !waitsForPlace(item)) continue;

    const conversation = await harness().conversation(id, context);

    if (hasStages(item)) {
      await conversation?.commit(async (tx) => {
        Object.assign(await requireItem(tx, id), { status: 'blocked', blocker: OLD_VM_WORK });
      }, context);
    }

    await conversation?.abort(context, { background: true });
  }
};
