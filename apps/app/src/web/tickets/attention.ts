import type { Dashboard } from '@visor/shared/dashboard';
import {
  isChat,
  type RemoteWaiting,
  remoteWaitingLabel,
  type Ticket,
  TICKET_KINDS,
} from '@visor/shared/types';
import { TICKET_STATUS } from '@visor/ui/status-presentation';

import { type InstancePage, useOpenConversation } from '@/web/instances/useOpenOnInstance';
import { orchestratorReason } from '@/web/orchestration/runs';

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

/** The chat on another instance that waits on the owner, where the question is. */
export const waitingPage = ({ instance, chat }: RemoteWaiting): InstancePage => ({
  instance,
  path: `/chat/${encodeURIComponent(chat.key)}`,
});

/** A linked instance's item there, or, for one whose chat elsewhere waits on the owner, that one. */
export const remotePage = (item: RemoteItem): InstancePage =>
  item.remoteWaiting
    ? waitingPage(item.remoteWaiting)
    : { instance: item.instance, path: remotePath(item) };

/**
 * Opens an item where the sidebar opens it, switching instance for a linked one, and for a chat
 * whose chat on another instance waits on the owner, to that one. `unanswered` names an instance
 * that didn't answer, for `InstanceUnanswered`.
 */
export const useOpenAttention = () => {
  const opener = useOpenConversation();

  const open = (item: AttentionItem) => {
    if (isRemote(item)) opener.open(remotePage(item));
    else if (item.remoteWaiting) opener.open(waitingPage(item.remoteWaiting));
    else opener.open(item.key);
  };

  return { ...opener, open };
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
