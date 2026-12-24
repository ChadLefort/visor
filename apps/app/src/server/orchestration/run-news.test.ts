import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';

import { createNews } from '~/server/runtime/news';

import { createRunNews } from './run-news';

const MAC = 'https://pi-mac.example.test';
const HEARD = 120_000;

const sources = ({ reaches = true, standing }: { reaches?: boolean; standing?: string } = {}) => {
  const heard = new Set<() => void>();
  const standings: Record<string, string> = standing ? { 'run-1': standing } : {};

  return {
    say: (next: string) => {
      standings['run-1'] = next;

      for (const tell of heard) tell();
    },
    watching: () => heard.size,
    newsOf: createRunNews(
      {
        link: () => ({
          nowOn: async () => ({ instance: { url: MAC, name: 'Mac' }, items: [], standings }),
          reachesHere: () => reaches,
          watchLinked: (watcher) => {
            heard.add(watcher);

            return () => {
              heard.delete(watcher);
            };
          },
        }),
        vmVisors: () => ({ standings: { news: createNews(), of: async () => undefined } }),
      },
      HEARD,
    ),
  };
};

test('only a place that says how work stands, and whose word gets here, is left alone for long', async () => {
  const within = async (given: Parameters<typeof sources>[0]) =>
    (await sources(given).newsOf(MAC, 'run-1')).within(5000);

  expect(await within({ standing: 'running:a' })).toBe(HEARD);
  expect(await within({ standing: 'running:a', reaches: false })).toBe(5000);
  expect(await within({})).toBe(5000);
});

test('work that ends between the look and the wait is heard of, and nothing is left listening', async () => {
  const { newsOf, say, watching } = sources({ standing: 'running:a' });
  const news = await newsOf(MAC, 'run-1');

  expect(news.settling).toBe(false);
  say('completed:b');
  expect(await news.changed(HEARD, BACKGROUND_CONTEXT)).toBe(true);
  expect(watching()).toBe(0);
  expect((await newsOf(MAC, 'run-1')).settling).toBe(true);
});

test('a wait ends with the task that waits', async () => {
  const { newsOf, watching } = sources({ standing: 'running:a' });
  const news = await newsOf(MAC, 'run-1');
  const stopping = new AbortController();
  const waiting = news.changed(HEARD, withAbortSignal(stopping.signal, BACKGROUND_CONTEXT));

  stopping.abort();
  await expect(waiting).rejects.toThrow();
  expect(watching()).toBe(0);
});
