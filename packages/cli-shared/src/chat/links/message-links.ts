import type { Message } from '@visor/shared/chats/transcript';
import { webUrl } from '@visor/shared/wire';

const LINK =
  /\[([^\]\n]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)|https?:\/\/(?:[^\s<>"'`()[\]]|\([^\s()]*\))+/g;

const TRAILING = /[.,;:!?*_~]+$/;

export type MessageLink = { url: string; label: string };

const linksIn = (text: string) =>
  [...text.matchAll(LINK)].flatMap(([whole, label, target]): MessageLink[] => {
    const url = webUrl(target ?? whole.replace(TRAILING, ''))?.href;

    return url ? [{ url, label: label ?? url }] : [];
  });

export const messageLinks = (messages: readonly Pick<Message, 'role' | 'text'>[]) => {
  const links = new Map<string, MessageLink>();

  for (const { role, text } of messages.toReversed()) {
    if (role === 'tool') continue;

    for (const link of linksIn(text)) if (!links.has(link.url)) links.set(link.url, link);
  }

  return [...links.values()];
};
