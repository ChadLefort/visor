import { needsOwner } from '@visor/shared/chats/ticket';
import type { RemoteWaiting } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { machineOf } from '@visor/shared/link/vm-address';
import { isRemote } from '@visor/shared/needs-you/listed-needs';
import type { AttentionItem } from '@visor/shared/needs-you/listed-needs';
import { waitingWords } from '@visor/shared/needs-you/needs-you-words';
import { priorityItems } from '@visor/shared/needs-you/priority';
import type { RemoteItem } from '@visor/shared/needs-you/priority';
import { remotePlace, waitingPlace } from '@visor/shared/needs-you/remote-place';
import { TICKET_STATUS } from '@visor/ui/feedback/status-presentation';

import { rowKey } from '~/web/conversation-list/row-key';
import { switchInstance } from '~/web/instances/useInstances';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { useIsLinked } from '~/web/settings/instances/link-hooks';

import { useLinkedItems } from './linked-items';

const newest = (a: AttentionItem, b: AttentionItem) => b.updatedAt.localeCompare(a.updatedAt);

export const useWorking = (dashboard?: Dashboard) => {
  const local = priorityItems(dashboard ?? { tickets: [] });
  const remote = useLinkedItems();

  return [...local.working, ...remote.working].sort(newest);
};

export const openRemoteWaiting = (waiting: RemoteWaiting) => {
  const { instance, page } = waitingPlace(waiting);

  return switchInstance(instance.url, page, instance.name);
};

export const openRemote = (item: RemoteItem, linked: (url: string) => boolean) => {
  const { instance, page } = remotePlace(item, linked);

  return switchInstance(instance.url, page, instance.name);
};

export const remoteInstanceName = (item: RemoteItem, linked: (url: string) => boolean) =>
  remotePlace(item, linked).instance.name;

export const useOpenAttention = () => {
  const [, select] = useSelectedTicket();
  const instance = useOpenOnInstance();
  const linked = useIsLinked();

  const open = (item: AttentionItem) => {
    const waiting = item.remoteWaiting;

    if (isRemote(item)) {
      void instance.open(remoteInstanceName(item, linked), () => openRemote(item, linked));
    } else if (waiting && machineOf(waiting.instance.url)) {
      void instance.open(waiting.instance.name, () => openRemoteWaiting(waiting));
    } else select(waiting?.chat.key ?? item.key);
  };

  return { ...instance, open };
};

export const attentionState = (item: AttentionItem) => {
  if (needsOwner(item)) return waitingWords(item);

  return item.status !== 'completed' && TICKET_STATUS[item.status].label;
};

export const attentionPlace = (item: AttentionItem) => rowKey(item.key);

export const attentionDetail = (item: AttentionItem) =>
  [attentionPlace(item), attentionState(item)].filter(Boolean).join(' · ');
