import type { RemoteWaiting } from '../chats/ticket';
import { machineOf } from '../link/vm-address';
import { conversationPage, itemPage } from '../navigation/web-shell';
import type { RemoteItem } from './priority';

export type RemotePlace = { instance: { url: string; name: string }; page: string };

export const waitingPlace = ({ instance, chat }: RemoteWaiting): RemotePlace => ({
  instance: { url: machineOf(instance.url), name: instance.name },
  page: conversationPage('chat', chat.key),
});

// oxlint-disable-next-line visor/comments -- the address comes from another machine
// Only the row's own instance vouches for the address it waits on, so it must be linked here too.
export const remotePlace = (item: RemoteItem, linked: (url: string) => boolean): RemotePlace =>
  item.remoteWaiting && linked(machineOf(item.remoteWaiting.instance.url))
    ? waitingPlace(item.remoteWaiting)
    : { instance: item.instance, page: itemPage(item) };
