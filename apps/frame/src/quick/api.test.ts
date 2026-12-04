import { afterEach, expect, it } from 'bun:test';

import type { FramePhotoChoices } from '@visor/shared/frame/frame';

import { createStore } from '../data/store';
import { changeBrightness, choosePhotos, photoChoices } from './api';

const realFetch = globalThis.fetch;
const sent: { url: string; body: unknown }[] = [];

const answer = (...responses: Response[]) => {
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({
        url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });

      return responses.shift() ?? Response.json({ ok: true });
    },
    { preconnect: realFetch.preconnect },
  );
};

afterEach(() => {
  globalThis.fetch = realFetch;
  sent.length = 0;
});

it('applies a brightness at once and posts the whole of it', async () => {
  const store = createStore({
    connection: { state: 'live' },
    brightness: { day: 80, night: 5 },
  });

  answer();

  const done = changeBrightness({ day: 40, night: 5 }, store);

  expect(store.get('brightness')).toEqual({ day: 40, night: 5 });
  await done;
  expect(sent).toEqual([{ url: '/api/frame/brightness', body: { day: 40, night: 5 } }]);
  expect(store.get('notice')).toBeUndefined();
});

it("goes back to Visor's brightness and says so when Visor doesn't take it", async () => {
  const streamed = { day: 80, night: 5 };

  const store = createStore({
    connection: { state: 'live' },
    brightness: streamed,
    streamedBrightness: streamed,
  });

  answer(Response.json({ error: 'Unavailable' }, { status: 503 }));
  await changeBrightness({ night: 10 }, store);

  expect(store.get('brightness')).toBe(streamed);
  expect(store.get('notice')?.text).toBe("Couldn't change the brightness. It stays as it was.");
});

it('never goes back to a brightness Visor refused too, when two in a row fail', async () => {
  const streamed = { day: 80, night: 5 };

  const store = createStore({
    connection: { state: 'live' },
    brightness: streamed,
    streamedBrightness: streamed,
  });

  answer(
    Response.json({ error: 'Unavailable' }, { status: 503 }),
    Response.json({ error: 'Unavailable' }, { status: 503 }),
  );
  await Promise.all([
    changeBrightness({ day: 40, night: 5 }, store),
    changeBrightness({ day: 20, night: 5 }, store),
  ]);

  expect(store.get('brightness')).toBe(streamed);
});

it('reads the photo choices, refusing ones outside the contract', async () => {
  const choices: FramePhotoChoices = {
    connected: true,
    source: { kind: 'recent' },
    order: 'shuffle',
    albums: [{ id: 'a1', name: 'Family', count: 412 }],
  };

  answer(Response.json(choices), Response.json({ connected: 'yes' }));

  expect(await photoChoices()).toEqual(choices);
  expect(sent[0]?.url).toBe('/api/frame/photo-source');
  await expect(photoChoices()).rejects.toThrow();
});

it('posts a photo choice, and says so when it fails', async () => {
  const store = createStore({ connection: { state: 'live' } });

  answer(Response.json({ ok: true }), Response.json({ error: 'No' }, { status: 503 }));

  expect(await choosePhotos({ source: { kind: 'album', id: 'a1' } }, store)).toBe(true);
  expect(sent[0]).toEqual({
    url: '/api/frame/photo-source',
    body: { source: { kind: 'album', id: 'a1' } },
  });
  expect(await choosePhotos({ order: 'shuffle' }, store)).toBe(false);
  expect(store.get('notice')?.text).toBe("Couldn't change the photos. They stay as they were.");
});
