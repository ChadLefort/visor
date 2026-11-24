import type { Dashboard } from '@visor/shared/dashboard';
import { waitingWords } from '@visor/shared/needs-you-words';
import { priorityItems, type RemoteItem } from '@visor/shared/priority';
import { needsOwner, type RemoteWaiting, type Ticket, TICKET_KINDS } from '@visor/shared/types';
import { TICKET_STATUS } from '@visor/ui/status-presentation';

import { rowKey } from '@/web/conversation-list/row-key';
import { switchInstance } from '@/web/instances/useInstances';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { useIsLinked } from '@/web/settings/instances/link-hooks';

import { useLinkedItems } from './linked-items';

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

/** Opens the chat on another instance that waits on the owner, or says false when it doesn't answer. */
export const openRemoteWaiting = ({ instance, chat }: RemoteWaiting) =>
  switchInstance(instance.url, `/chat/${encodeURIComponent(chat.key)}`, instance.name);

// Where Visor may go for the chat a linked item waits on: that instance named it, so it must be linked here.
const waitingThere = (item: RemoteItem, linked: (url: string) => boolean) =>
  item.remoteWaiting && linked(item.remoteWaiting.instance.url) ? item.remoteWaiting : undefined;

/** Opens a linked instance's item there, or the chat on another linked instance it waits on; false when it doesn't answer. */
export const openRemote = (item: RemoteItem, linked: (url: string) => boolean) => {
  const waiting = waitingThere(item, linked);

  return waiting
    ? openRemoteWaiting(waiting)
    : switchInstance(item.instance.url, remotePath(item), item.instance.name);
};

/** The linked instance a linked item opens on: its own, or the one whose chat waits on the owner. */
export const remoteInstanceName = (item: RemoteItem, linked: (url: string) => boolean) =>
  (waitingThere(item, linked) ?? item).instance.name;

/** Opens an item where the sidebar opens it. `unanswered` names an instance that didn't answer, for `InstanceUnanswered`. */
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

/** What it waits on the owner for, in Needs you's words, or what it's doing. */
export const attentionState = (item: AttentionItem) => {
  if (needsOwner(item)) return waitingWords(item);

  return item.status !== 'completed' && TICKET_STATUS[item.status].label;
};

/** An item's ticket key, when it has one. The linked instance it's on is its row's mark. */
export const attentionPlace = (item: AttentionItem) => rowKey(item.key);

/** Where an item is and what it's doing, in words short enough for a row. */
export const attentionDetail = (item: AttentionItem) =>
  [attentionPlace(item), attentionState(item)].filter(Boolean).join(' · ');
