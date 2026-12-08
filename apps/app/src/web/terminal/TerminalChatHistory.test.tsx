/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { TERMINAL_CHAT_LIMITS } from '@visor/shared/terminal/terminal-chat';

import { claudeSnapshot, latestStream, openClaudeChat, reply } from './terminal-chat.fixture';

test('keeps the messages newer ones push out of the window until the session changes', async () => {
  await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        messages: [reply('m1', 'First reply'), reply('m2', 'Second reply')],
        revision: 1,
      }),
    );
  });

  await screen.findByText('First reply');

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        messages: [reply('m2', 'Second reply'), reply('m3', 'Third reply')],
        revision: 2,
      }),
    );
  });

  await screen.findByText('Third reply');
  expect(screen.getByText('First reply')).toBeTruthy();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        sessionId: 'sess-2',
        messages: [reply('n1', 'New session reply')],
        revision: 3,
      }),
    );
  });

  await screen.findByText('New session reply');
  expect(screen.queryByText('First reply')).toBeNull();
});

test('automatically loads earlier messages when scrolling near the top without a Load earlier button', async () => {
  await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        hasEarlier: true,
        messages: [{ id: 'm1', role: 'assistant', text: 'Latest message' }],
        revision: 1,
      }),
    );
  });

  await screen.findByText('Latest message');
  expect(screen.queryByRole('button', { name: 'Load earlier' })).toBeNull();

  const region = screen.getByRole('region', { name: 'Claude Code chat messages' });

  Object.defineProperty(region, 'clientHeight', { value: 400, configurable: true });
  Object.defineProperty(region, 'scrollHeight', { value: 1200, configurable: true });
  Object.defineProperty(region, 'scrollTop', { value: 40, writable: true, configurable: true });

  fireEvent.scroll(region);

  await waitFor(() =>
    expect(latestStream()?.url).toContain(
      `limit=${TERMINAL_CHAT_LIMITS.default + TERMINAL_CHAT_LIMITS.step}`,
    ),
  );
});

test('keeps the reader on the same messages when a page of earlier ones lands above them', async () => {
  const call = (id: string) => ({
    id,
    role: 'tool' as const,
    text: '',
    toolName: 'bash',
    toolCallId: id,
    toolPhase: 'call' as const,
    toolArguments: '{"command":"ls"}',
  });

  await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        hasEarlier: true,
        messages: [call('t3'), reply('m4', 'Fourth reply')],
        tools: [],
        revision: 1,
      }),
    );
  });

  await screen.findByText('Fourth reply');

  const region = screen.getByRole('region', { name: 'Claude Code chat messages' });
  const reply4 = region.querySelector('.timeline-content')?.children[1];
  let reply4Top = 120;

  Object.defineProperty(reply4, 'offsetTop', { get: () => reply4Top, configurable: true });
  Object.defineProperty(region, 'clientHeight', { value: 400, configurable: true });
  Object.defineProperty(region, 'scrollHeight', { value: 3000, configurable: true });
  Object.defineProperty(region, 'scrollTop', { value: 900, writable: true, configurable: true });
  fireEvent.scroll(region);
  await waitFor(() =>
    expect(latestStream()?.url).toContain(
      `limit=${TERMINAL_CHAT_LIMITS.default + TERMINAL_CHAT_LIMITS.step}`,
    ),
  );

  act(() => {
    reply4Top = 760;
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        messages: [reply('m1', 'First reply'), call('t2'), call('t3'), reply('m4', 'Fourth reply')],
        tools: [],
        revision: 1,
      }),
    );
  });

  await screen.findByText('First reply');
  expect(region.scrollTop).toBe(900 + 760 - 120);
});
