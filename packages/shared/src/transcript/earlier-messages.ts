import type { Message } from '../chats/transcript';

export type KeptMessages = { latest: Message[]; slid: Message[] };

export const keepSlid = (kept: KeptMessages, latest: Message[]): KeptMessages => {
  const shown = new Set(latest.map((item) => item.id));

  return { latest, slid: [...kept.slid, ...kept.latest.filter((item) => !shown.has(item.id))] };
};

export const joinMessages = (lists: Message[][]) => {
  const seen = new Set<string>();

  return lists
    .flat()
    .reverse()
    .filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)))
    .reverse();
};
