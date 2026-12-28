import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { Message } from '@visor/shared/chats/transcript';
import { lastAssistantText } from '@visor/shared/chats/turn';

import { clip } from './text';
import type { ChatTurn } from './turn';
import { pendingQuestion } from './turn-end';

const NEEDS: Partial<Record<ChatTurn['status'], string>> = {
  blocked: "It's blocked and needs the owner there.",
  approval: "It's waiting for the owner's approval there.",
  stopped: 'It was stopped there.',
};

const GAP = '\n\n';
const BETWEEN_ANSWERS = '\n\n---\n\n';

const byQuestion = (messages: readonly Message[]) => {
  const turns: { id: string; messages: Message[] }[] = [];

  for (const message of messages) {
    if (message.role === 'user' && !message.source) turns.push({ id: message.id, messages: [] });

    turns.at(-1)?.messages.push(message);
  }

  return turns;
};

const answersOf = ({ messages, asks = [], note }: ChatTurn, last: string | undefined) => {
  const fresh = messages.slice(messages.findIndex(({ id }) => id === last) + 1);
  const isFresh = new Set(fresh);

  const turns = byQuestion(messages).flatMap(({ id, messages: said }, index) => {
    const text = lastAssistantText(said.filter((message) => isFresh.has(message)));

    return text ? [{ text, asked: asks.includes(id) || (!last && index === 0) }] : [];
  });

  if (turns.filter(({ asked }) => asked).length > 1) {
    return turns
      .filter(({ asked }, index) => asked || index === turns.length - 1)
      .map(({ text }) => text);
  }

  const answer = lastAssistantText(note ? fresh : messages);

  return answer ? [answer] : [];
};

const longestIn = (texts: readonly string[], room: number) => {
  let left = room;

  for (const [index, { length }] of texts.toSorted((a, b) => a.length - b.length).entries()) {
    const share = Math.floor(left / (texts.length - index));

    if (length > share) return share;

    left -= length;
  }

  return room;
};

export const reportOf = (turn: ChatTurn, last?: string) => {
  const { status, messages, waits, note } = turn;
  const answers = answersOf(turn, last);
  const asked = pendingQuestion(messages)?.question ?? (NEEDS[status] ? undefined : waits);
  const waiting = asked ? `It's waiting for the owner there: ${asked}` : NEEDS[status];
  const after = [note, waiting].flatMap((text) => (text ? [text] : []));

  const joined = (texts: readonly string[]) =>
    [texts.slice(0, answers.length).join(BETWEEN_ANSWERS), ...texts.slice(answers.length)]
      .filter(Boolean)
      .join(GAP);

  const texts = [...answers, ...after];
  const whole = joined(texts) || 'It finished without an answer.';

  if (answers.length < 2 || whole.length <= MAX_MESSAGE_LENGTH) {
    return clip(whole, MAX_MESSAGE_LENGTH);
  }

  const between = whole.length - texts.reduce((length, text) => length + text.length, 0);
  const longest = longestIn(texts, MAX_MESSAGE_LENGTH - between);

  return joined(texts.map((text) => clip(text, longest)));
};
