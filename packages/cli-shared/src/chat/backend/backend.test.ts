import { afterEach, expect, test } from 'bun:test';

import { SSE_EVENTS, VIEW_STREAMS } from '@visor/shared/streams/transport';
import * as z from 'zod/mini';

import { fixtureBackend } from './backend.fixture';
import { createChatBackend } from './client';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const backend = (answers?: Record<string, unknown>) => {
  const started = fixtureBackend(answers);

  cleanups.push(started.close);

  return started;
};

const Named = z.object({ name: z.string() });

const events = (path: string, { chats }: ReturnType<typeof backend>) => {
  const seen: unknown[] = [];
  let told = () => {};

  const close = chats.follow(path, {
    onOpen: () => {},
    onEvent: (event, value) => {
      seen.push([event, value]);
      told();

      return event !== 'refused';
    },
    onDrop: () => {},
  });

  cleanups.push(close);

  const count = async (total: number) => {
    while (seen.length < total) {
      await new Promise<void>((resolve) => {
        told = resolve;
      });
    }

    return seen;
  };

  return { count };
};

test('signs in once for every request, and again when the backend forgets it', async () => {
  const started = backend({ '/api/models': { name: 'Opus' } });

  await Promise.all([
    started.chats.get('/api/models', Named),
    started.chats.get('/api/models', Named),
  ]);

  expect(started.signIns()).toBe(1);

  started.signOut();

  expect(await started.chats.get('/api/models', Named)).toEqual({ name: 'Opus' });
  expect(started.signIns()).toBe(2);
});

test('tries the sign-in again after one that failed', async () => {
  const started = backend({ '/api/models': { name: 'Opus' } });
  let running = false;

  const chats = createChatBackend(async () => {
    if (!running) throw new Error('Visor backend is not running.');

    return started.signIn();
  });

  await expect(chats.get('/api/models', Named)).rejects.toThrow('not running');

  running = true;

  expect(await chats.get('/api/models', Named)).toEqual({ name: 'Opus' });
});

test('refuses an answer of another shape', async () => {
  const started = backend({ '/api/models': { title: 'Opus' } });

  await expect(started.chats.get('/api/models', Named)).rejects.toThrow('cannot read');
});

test('opens its own pages where it is signed in, and web links as they are', async () => {
  const started = backend();

  await started.chats.browse('/jira/PROJ-1');
  await started.chats.browse('https://docs.example.test/a');

  const { origin } = await started.signIn();

  expect(started.opened).toEqual([`${origin}/jira/PROJ-1`, 'https://docs.example.test/a']);
});

test.each(['file:///etc/hosts', 'javascript:alert(1)', '//other.test/login', '-a Calculator'])(
  'never opens %p',
  async (target) => {
    const started = backend();

    await expect(started.chats.browse(target)).rejects.toThrow("isn't a web link");
    expect(started.opened).toEqual([]);
  },
);

test('opens a stream again after something it cannot use', async () => {
  const started = backend();
  const path = '/api/tickets/chat-1/events';
  const again = started.reopened(path);
  const seen: string[] = [];

  cleanups.push(
    started.chats.follow(path, {
      onOpen: () => {},
      onEvent: (event) => {
        seen.push(event);

        return seen.length > 1;
      },
      onDrop: () => {},
    }),
  );
  started.show(path, 'first');
  await again;

  const twice = started.reopened(path);

  await twice;
  expect(seen).toHaveLength(1);
});

test('says a dropped stream was working, and that a retry which fails is not', async () => {
  const started = backend();
  const path = '/api/tickets/chat-1/events';
  const drops: boolean[] = [];
  const again = Promise.withResolvers<void>();

  started.show(path, 'first');

  const open = Promise.withResolvers<void>();

  cleanups.push(
    started.chats.follow(path, {
      onOpen: () => {},
      onEvent: () => {
        open.resolve();

        return true;
      },
      onDrop: (_error, first = false) => {
        drops.push(first);

        if (drops.length === 2) again.resolve();
      },
    }),
  );
  await open.promise;
  started.refuse(path, 'Restarting.');
  started.drop(path);
  await again.promise;
  expect(drops).toEqual([true, false]);
});

test('opens a stream again once it ends', async () => {
  const started = backend();
  const path = '/api/tickets/chat-1/events';

  started.show(path, 'first');

  const stream = events(path, started);

  await stream.count(1);

  const again = started.reopened(path);

  started.drop(path);
  await again;

  expect(await stream.count(2)).toEqual([
    [VIEW_STREAMS.snapshot.event, { revision: 0, value: 'first' }],
    [SSE_EVENTS.snapshot, { revision: 0, value: 'first' }],
  ]);
});
