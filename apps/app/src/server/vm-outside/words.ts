import type { PassedWord } from '@visor/shared/link/link';

type Word = { id: string; at: number; used: Map<string, string> };

const KEPT = 10;
const CHATS = 500;
const COUNTS_MS = 24 * 60 * 60_000;

export const createOwnerWords = () => {
  const chats = new Map<string, Word[]>();

  const heardAs = (chat: string, claimed: PassedWord | undefined) =>
    chats.get(chat)?.find(({ id, at }) => id === claimed?.id && Date.now() - at <= COUNTS_MS);

  return {
    isHeard: (chat: string, claimed: PassedWord | undefined) =>
      heardAs(chat, claimed) !== undefined,
    heard: (chat: string, id: string) => {
      const words = chats.get(chat) ?? [];

      if (words.some((word) => word.id === id)) return;

      chats.delete(chat);
      chats.set(chat, [...words, { id, at: Date.now(), used: new Map() }].slice(-KEPT));

      const [oldest] = chats.keys();

      if (chats.size > CHATS && oldest !== undefined) chats.delete(oldest);
    },
    pass: (
      chat: string,
      claimed: PassedWord | undefined,
      { address, work }: { address: string; work: string },
    ): PassedWord | undefined => {
      const word = heardAs(chat, claimed);

      if (!word || (word.used.get(address) ?? work) !== work) return undefined;

      word.used.set(address, work);

      return { id: word.id, age: Date.now() - word.at };
    },
  };
};

export type OwnerWords = ReturnType<typeof createOwnerWords>;
