/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderHook } from '@testing-library/react';
import type { Message } from '@visor/shared/chats/transcript';

import { useReadAloud } from './useReadAloud';

const reply = (id: string, extra: Partial<Message> = {}): Message => ({
  id,
  role: 'assistant',
  text: `Reply ${id}`,
  ...extra,
});

const ask = (id: string): Message => ({ id, role: 'user', text: `Ask ${id}` });

it('reads aloud only a reply that arrives while the chat is open, once its turn settles', () => {
  const opened = [ask('1'), reply('2')];

  const view = renderHook(({ messages, settled }) => useReadAloud(messages, settled), {
    initialProps: { messages: opened, settled: true },
  });

  expect(view.result.current).toBeUndefined();

  view.rerender({ messages: [...opened, ask('3'), reply('4')], settled: false });
  expect(view.result.current).toBeUndefined();

  view.rerender({ messages: [...opened, ask('3'), reply('4')], settled: true });
  expect(view.result.current).toBe('4');
});

it('stays quiet when a stale chat catches up on a reply it never saw running', () => {
  const view = renderHook(({ messages }) => useReadAloud(messages, true), {
    initialProps: { messages: [ask('1')] },
  });

  view.rerender({ messages: [ask('1'), reply('2')] });
  expect(view.result.current).toBeUndefined();
});

it("skips a subagent's report, an error and an empty reply", () => {
  const view = renderHook(({ messages, settled }) => useReadAloud(messages, settled), {
    initialProps: { messages: [ask('1')], settled: false },
  });

  view.rerender({
    settled: true,
    messages: [
      ask('1'),
      reply('2'),
      reply('3', { source: 'agent' }),
      reply('4', { error: true }),
      reply('5', { text: ' ' }),
    ],
  });

  expect(view.result.current).toBe('2');
});
