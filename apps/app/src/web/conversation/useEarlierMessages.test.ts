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

type Page = { messages: Message[]; before?: string };

const transcript = (pages: Record<string, Page>, latest: Message[]) => {
  const fetches = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
        const page = pages[url.searchParams.get('before') ?? ''];

        return page ? Response.json(page) : Response.json({ error: 'No page.' }, { status: 500 });
      },
      { preconnect: () => {} },
    ),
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
        before: shown[0]?.id,
      }),
    { initialProps: { shown: latest }, wrapper },
  );

  act(() => hook.result.current.show());

  return { ...hook, fetches };
};

it('keeps the messages the latest page lets go of after older pages were read', async () => {
  const { result, rerender, fetches } = transcript(
    { c: { messages: messages('a', 'b') } },
    messages('c', 'd', 'e'),
  );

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
  const { result } = transcript({ b: { messages: messages('a', 'b', 'c') } }, [
    ...messages('b'),
    { id: 'c', role: 'assistant', text: 'newer' },
    ...messages('d', 'e'),
  ]);

  await waitFor(() =>
    expect(texts(result.current.snapshot.messages)).toEqual(['a', 'b', 'newer', 'd', 'e']),
  );
});

it('reads each older page once, from where the one after it starts', async () => {
  const { result, fetches } = transcript(
    {
      e: { messages: messages('c', 'd'), before: 'c' },
      c: { messages: messages('a', 'b') },
    },
    messages('e', 'f'),
  );

  await waitFor(() =>
    expect(texts(result.current.snapshot.messages)).toEqual(['c', 'd', 'e', 'f']),
  );
  expect(result.current.more).toBe(true);
  act(() => result.current.show());
  await waitFor(() =>
    expect(texts(result.current.snapshot.messages)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']),
  );
  expect(result.current.more).toBe(false);
  expect(fetches).toHaveBeenCalledTimes(2);
});

it('starts over from the latest page when nothing says what came between', async () => {
  const { result, rerender } = transcript(
    { c: { messages: messages('a', 'b') }, x: { messages: messages('v', 'w'), before: 'v' } },
    messages('c', 'd'),
  );

  await waitFor(() => expect(result.current.snapshot.messages).toHaveLength(4));
  rerender({ shown: messages('x', 'y') });
  expect(texts(result.current.snapshot.messages)).toEqual(['x', 'y']);
  expect(result.current.more).toBe(true);
  act(() => result.current.show());
  await waitFor(() =>
    expect(texts(result.current.snapshot.messages)).toEqual(['v', 'w', 'x', 'y']),
  );
});
