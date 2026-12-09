/** @vitest-environment happy-dom */
import { expect, it, spyOn } from 'bun:test';

import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Message } from '@visor/shared/chats/transcript';
import { restoreAfterTest, testQueryClient } from '@visor/testing/render.fixture';
import { createElement } from 'react';
import type { ReactNode } from 'react';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { useEarlierMessages } from '~/web/conversation/useEarlierMessages';

const messages = (...ids: string[]): Message[] =>
  ids.map((id) => ({ id, role: 'assistant', text: id }));

const texts = (list: Message[]) => list.map((item) => item.text);

const transcript = (earlier: Message[], latest: Message[]) => {
  const fetches = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(async () => Response.json({ messages: earlier }), { preconnect: () => {} }),
  );

  restoreAfterTest(() => fetches.mockRestore());

  const client = testQueryClient();

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);

  const hook = renderHook(
    ({ shown }: { shown: Message[] }) =>
      useEarlierMessages({
        ...activitySnapshot('completed', ''),
        messages: shown,
        earlier: true,
      }),
    { initialProps: { shown: latest }, wrapper },
  );

  act(() => hook.result.current.show());

  return { ...hook, fetches };
};

it('keeps the messages the latest page lets go of after older pages were read', async () => {
  const { result, rerender, fetches } = transcript(messages('a', 'b'), messages('c', 'd', 'e'));

  rerender({ shown: messages('d', 'e', 'f') });
  rerender({ shown: messages('f', 'g', 'h') });

  await waitFor(() =>
    expect(texts(result.current.snapshot.messages)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
      'g',
      'h',
    ]),
  );
  expect(fetches).toHaveBeenCalledTimes(1);
});

it('joins overlapping pages once each, in order, with the newest copy of a message', async () => {
  const { result } = transcript(messages('a', 'b', 'c'), [
    ...messages('b'),
    { id: 'c', role: 'assistant', text: 'newer' },
    ...messages('d', 'e'),
  ]);

  await waitFor(() =>
    expect(texts(result.current.snapshot.messages)).toEqual(['a', 'b', 'newer', 'd', 'e']),
  );
});
