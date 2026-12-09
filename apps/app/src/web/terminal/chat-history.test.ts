/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderHook } from '@testing-library/react';
import { TERMINAL_CHAT_LIMITS } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';

import { earlierChatLimit, useChatHistory } from './chat-history';
import fixtures from './chat-history.fixtures.json';
import { claudeSnapshot, reply } from './terminal-chat.fixture';

type History = { sessionId: string | null; agentId?: string | null; ids: string[] };

const snapshot = ({ sessionId, agentId = null, ids }: History) =>
  claudeSnapshot({ sessionId, agentId, messages: ids.map((id) => reply(id, id)) });

const shownAfter = (shown: History, next: History) => {
  const { result, rerender } = renderHook(
    ({ current }: { current: TerminalChatSnapshot }) => useChatHistory(current),
    { initialProps: { current: snapshot(shown) } },
  );

  rerender({ current: snapshot(next) });

  return result.current?.messages.map(({ id }) => id);
};

const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => `m${from + index}`);

// oxlint-disable-next-line visor/comments -- the hook caps at the real shared limit
// The hook caps at TERMINAL_CHAT_LIMITS.max, so the fixture's case with a smaller cap is checked
// at the real one below.
it.each(fixtures.join.filter(({ max }) => max === TERMINAL_CHAT_LIMITS.max))(
  '$name',
  ({ shown, next, expected }) => {
    expect(shownAfter(shown, next)).toEqual(expected);
  },
);

it('keeps no more than the most a window holds', () => {
  const { max } = TERMINAL_CHAT_LIMITS;

  expect(
    shownAfter(
      { sessionId: 's1', ids: range(0, max) },
      { sessionId: 's1', ids: range(max - 2, max + 2) },
    ),
  ).toEqual(range(2, max + 2));
});

it.each(fixtures.earlier)('$name', ({ limit, shown, step, max, next }) => {
  expect(earlierChatLimit(limit, shown, { step, max })).toBe(next ?? undefined);
});
