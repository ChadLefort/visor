/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';

import { DashboardSearchSchema } from '~/web/router/search';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { MessageItem } from './messages/MessageItem';

const DrawnMessage = MessageItem;
let messageRenders = 0;

await mock.module('./messages/MessageItem', () => ({
  MessageItem: (props: ComponentProps<typeof MessageItem>) => {
    messageRenders += 1;

    return DrawnMessage(props);
  },
}));

const { openFixtureStream, StreamFixture } = await import('./ConversationStream.fixture');

let stream: ReturnType<typeof openFixtureStream> | undefined;

// oxlint-disable-next-line visor/comments -- reduced motion skips typing; reveal.test covers it
// The reply shows as it arrives, as with motion reduced, so this follows the stream rather than its
// typing, which reveal.test.ts covers.
const device = () =>
  (window as { happyDOM?: { settings: { device: { prefersReducedMotion: string } } } }).happyDOM
    ?.settings.device;

beforeEach(() => {
  const settings = device();

  if (!settings) throw new Error('No happy-dom settings to reduce motion with.');

  settings.prefersReducedMotion = 'reduce';
});

afterEach(() => {
  stream?.close();
  stream = undefined;

  const settings = device();

  if (settings) settings.prefersReducedMotion = 'no-preference';
});

const count = (selector: string) => document.querySelectorAll(selector).length;

const text = (selector: string) =>
  document.querySelector(`${selector} .markdown-body`)?.textContent;

test('a long reply renders fully once through reconnect, resume and settlement', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  });

  stream = openFixtureStream(queryClient);

  const { streamReply, reconnectReply } = stream;

  await renderWebComponent(<StreamFixture />, {
    queryClient,
    validateSearch: DashboardSearchSchema,
  });

  const reply = 'A streamed reply with 🛹 and quoted text. '.repeat(140);

  for (let length = 200; length < reply.length; length += 200) {
    if (length === 2800) act(reconnectReply);

    act(() => streamReply(reply.slice(0, length), false));
    await waitFor(() => expect(text('.message-partial')).toBe(reply.slice(0, length).trim()));
    expect(count('.message-partial')).toBe(1);
  }

  act(() => streamReply(reply, true));
  await waitFor(() => expect(text('.message-assistant')).toBe(reply.trim()));
  expect(count('.message-assistant')).toBe(1);
  await waitFor(() => expect(count('.message-partial')).toBe(0));
  expect(count('.message-assistant')).toBe(1);
});

test('thinking that streams in renders no message again', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  });

  stream = openFixtureStream(queryClient);

  const { streamThinking } = stream;

  await renderWebComponent(<StreamFixture />, {
    queryClient,
    validateSearch: DashboardSearchSchema,
  });

  act(() => streamThinking('Reading'));
  await waitFor(() => expect(document.body.textContent).toContain('Reading'));
  expect(messageRenders).toBeGreaterThan(0);
  messageRenders = 0;

  act(() => streamThinking('Reading the tests'));
  await waitFor(() => expect(document.body.textContent).toContain('Reading the tests'));
  expect(messageRenders).toBe(0);
});
