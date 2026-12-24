import { MAX_EARLIER_PAGES } from '../chats/conversation';
import type { Message } from '../chats/transcript';

export type KeptMessages = { latest: Message[]; slid: Message[]; before?: string };

type EarlierPage = { messages: Message[]; before?: string };

export const nextEarlier = (last: EarlierPage, pages: readonly EarlierPage[]) =>
  pages.length < MAX_EARLIER_PAGES ? last.before : undefined;

export const keepSlid = (kept: KeptMessages, latest: Message[]): KeptMessages => {
  const shown = new Set(latest.map((item) => item.id));
  const slid = kept.latest.filter((item) => !shown.has(item.id));

  if (kept.before === undefined || slid.length === kept.latest.length) return { latest, slid: [] };

  return { ...kept, latest, slid: [...kept.slid, ...slid] };
};

export const joinEarlier = (pages: readonly EarlierPage[], { slid, latest }: KeptMessages) => {
  const seen = new Set<string>();

  return [...pages.toReversed().map((page) => page.messages), slid, latest]
    .flat()
    .reverse()
    .filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)))
    .reverse();
};
