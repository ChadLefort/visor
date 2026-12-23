import type { ChatTurn } from '~/server/chats/turn';

import type { Start } from './saved-starts';
import type { Undelivered } from './undelivered';

const markOfKept = (start: Start | undefined) =>
  start?.error && start.followUps?.length
    ? Bun.hash(
        JSON.stringify([start.error, start.followUps.map(({ requestId }) => requestId)]),
      ).toString(36)
    : '';

const readMark = (mark = '') => {
  const [dropped, kept, chat] = mark.split(' ');

  return chat === undefined
    ? { dropped: 0, kept: '', chat: mark }
    : { dropped: Number(dropped), kept, chat };
};

export const unsentSince = (
  mark: string | undefined,
  start: Start | undefined,
  undelivered: readonly Undelivered[],
) => {
  const known = readMark(mark);
  const kept = markOfKept(start);

  const news = [
    ...undelivered
      .slice(known.dropped)
      .map(({ reason }) => `A follow-up wasn't delivered. ${reason}`),
    ...(kept && kept !== known.kept
      ? [
          `A follow-up is kept and goes in once the VM answers, so don't send it again. ${start?.error}`,
        ]
      : []),
  ];

  return {
    known: known.chat,
    isKnown: (chat: string) => !news.length && known.chat === chat,
    tell: (turn: ChatTurn & { mark: string }): ChatTurn => {
      const isSame = turn.mark === known.chat;

      if (!news.length && isSame) return { ...turn, mark };

      const said = isSame || !turn.note ? news : [turn.note, ...news];

      return {
        ...turn,
        mark: [undelivered.length, kept, turn.mark].join(' '),
        ...(news.length ? { failed: true } : {}),
        ...(said.length ? { note: said.join('\n\n') } : {}),
      };
    },
  };
};
