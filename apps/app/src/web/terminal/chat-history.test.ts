import { expect, it } from 'bun:test';

import { earlierChatLimit, joinChatHistory } from './chat-history';
import fixtures from './chat-history.fixtures.json';

const history = ({
  sessionId,
  agentId = null,
  ids,
}: {
  sessionId: string | null;
  agentId?: string | null;
  ids: string[];
}) => ({
  sessionId,
  agentId,
  messages: ids.map((id) => ({ id, role: 'assistant' as const, text: id })),
});

it.each(fixtures.join)('$name', ({ shown, next, max, expected }) => {
  const joined = joinChatHistory(history(shown), history(next), max);

  expect(joined.messages.map(({ id }) => id)).toEqual(expected);
});

it.each(fixtures.earlier)('$name', ({ limit, shown, step, max, next }) => {
  expect(earlierChatLimit(limit, shown, { step, max })).toBe(next ?? undefined);
});
