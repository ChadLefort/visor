import type { Dashboard } from '@visor/shared/dashboard';
import {
  isChat,
  type RemoteWaiting,
  remoteWaitingLabel,
  type Ticket,
  TICKET_KINDS,
} from '@visor/shared/types';
import { TICKET_STATUS } from '@visor/ui/status-presentation';

import { switchInstance } from '@/web/instances/useInstances';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';
import { orchestratorReason } from '@/web/orchestration/runs';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { useIsLinked } from '@/web/settings/instances/link-hooks';

import { priorityItems } from './filters';
import { type RemoteItem, useLinkedItems } from './linked-items';

export type AttentionItem = Ticket | RemoteItem;

export const isRemote = (item: AttentionItem): item is RemoteItem => 'instance' in item;

const newest = (a: AttentionItem, b: AttentionItem) => b.updatedAt.localeCompare(a.updatedAt);

/** What's working, on this instance and every linked one, newest first. */
export const useWorking = (dashboard?: Dashboard) => {
  const local = priorityItems(dashboard ?? { tickets: [] });
  const remote = useLinkedItems();

  return [...local.working, ...remote.working].sort(newest);
};

/** A linked instance's row in a list: it opens there, but can't be picked here. */
export const linkedRowKey = (item: RemoteItem) => `${item.instance.url}:${item.key}`;

const remotePath = (item: RemoteItem) =>
  TICKET_KINDS[item.kind ?? 'coding'].route.replace('$key', encodeURIComponent(item.key));

/**
 * Opens the chat on another instance that waits on the owner, where the question is, or says false
 * when that instance doesn't answer.
 */
export const openRemoteWaiting = ({ instance, chat }: RemoteWaiting) =>
  switchInstance(instance.url, `/chat/${encodeURIComponent(chat.key)}`, instance.name);

// The chat on another instance a linked item waits on, when Visor may go there: that instance
// named it, so it has to be one linked here, or the item opens on its own instance instead.
const waitingThere = (item: RemoteItem, linked: (url: string) => boolean) =>
  item.remoteWaiting && linked(item.remoteWaiting.instance.url) ? item.remoteWaiting : undefined;

/**
 * Opens a linked instance's item there, or, for a chat whose chat on another linked instance waits
 * on the owner, that one; false when the instance doesn't answer.
 */
export const openRemote = (item: RemoteItem, linked: (url: string) => boolean) => {
  const waiting = waitingThere(item, linked);

  return waiting
    ? openRemoteWaiting(waiting)
    : switchInstance(item.instance.url, remotePath(item), item.instance.name);
};

/** The linked instance a linked item opens on: its own, or the one whose chat waits on the owner. */
export const remoteInstanceName = (item: RemoteItem, linked: (url: string) => boolean) =>
  (waitingThere(item, linked) ?? item).instance.name;

/**
 * Opens an item where the sidebar opens it, switching instance for a linked one, and for a chat
 * whose chat on another instance waits on the owner, to that one. `unanswered` names an instance
 * that didn't answer, for `InstanceUnanswered`.
 */
export const useOpenAttention = () => {
  const [, select] = useSelectedTicket();
  const instance = useOpenOnInstance();
  const linked = useIsLinked();

  const open = (item: AttentionItem) => {
    const waiting = item.remoteWaiting;

    if (isRemote(item))
      void instance.open(remoteInstanceName(item, linked), () => openRemote(item, linked));
    else if (waiting) void instance.open(waiting.instance.name, () => openRemoteWaiting(waiting));
    else select(item.key);
  };

  return { ...instance, open };
};

/** What it's doing, or who or what it's waiting on the owner for. */
export const attentionState = (item: AttentionItem) => {
  if (item.remoteWaiting) return remoteWaitingLabel(item.remoteWaiting);

  const reason = orchestratorReason(item);

  if (reason) return reason;

  if (item.question) return 'Asked you';

  if (item.unseenCompletion) return 'Finished';

  return item.status !== 'completed' && TICKET_STATUS[item.status].label;
};

/** Where an item is: the linked instance it's on and its key, when it has those. */
export const attentionPlace = (item: AttentionItem) =>
  [isRemote(item) && item.instance.name, !isChat(item) && item.key].filter(Boolean).join(' · ');

/** Where an item is and what it's doing, in words short enough for a row. */
export const attentionDetail = (item: AttentionItem) =>
  [attentionPlace(item), attentionState(item)].filter(Boolean).join(' · ');
