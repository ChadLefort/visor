import { afterEach, expect, test, vi } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FramePhotosSchema } from '@visor/frame-shared/wire/frame';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { encodePng, paint } from '~/server/images/png.fixture';

import type { ImmichFace, ImmichPhoto } from './client';
import { createFaceCache, FACES_FILE } from './faces';
import { openImmich } from './service';

const KEY = 'k'.repeat(43);
const ALBUM = '11111111-1111-4111-8111-111111111111';
const asset = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  vi.useRealTimers();

  for (const close of cleanup.splice(0).reverse()) await close();
});

const clock = () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-12T15:00:00Z') });

  return { pass: (ms: number) => vi.setSystemTime(Date.now() + ms) };
};

const directory = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-immich-faces-'));

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  return join(root, 'frame-photos');
};

const face = (
  [x1, y1, x2, y2]: [number, number, number, number],
  imageWidth = 1440,
  imageHeight = 1080,
): ImmichFace => ({
  boundingBoxX1: x1,
  boundingBoxY1: y1,
  boundingBoxX2: x2,
  boundingBoxY2: y2,
  imageWidth,
  imageHeight,
});

const LANDSCAPE = { id: asset(1), width: 4000, height: 3000 };

const SUBJECT_FOCUS: [number, number] = [0.01, 0.99];

const focusOf = async (faces: ImmichFace[], photo: ImmichPhoto, orientation?: number) => {
  const cache = createFaceCache({
    folder: await directory(),
    client: { faces: async () => faces, orientation: async () => orientation },
    subject: async () => SUBJECT_FOCUS,
  });

  await cache.focus([photo]);
  await cache.settled();

  return (await cache.focus([photo])).get(photo.id);
};

test("one face's center is the focus, as shares of the photo", async () => {
  expect(await focusOf([face([1000, 100, 1200, 300])], LANDSCAPE)).toEqual([0.764, 0.185]);
});

test('a big face counts more than a small one far behind it', async () => {
  // A 400 by 400 face on the left and a 40 by 40 one on the right: 100 times the area.
  const focus = await focusOf(
    [face([100, 300, 500, 700]), face([1300, 300, 1340, 340])],
    LANDSCAPE,
  );

  expect(focus?.[0]).toBeCloseTo((300 * 100 + 1320) / 101 / 1440, 3);
  expect(focus?.[0]).toBeLessThan(0.25);
});

test('each face is read against the size of the image it was found on', async () => {
  const onPreview = await focusOf([face([720, 540, 820, 640], 1440, 1080)], LANDSCAPE);
  const onOriginal = await focusOf([face([2000, 1500, 2278, 1778], 4000, 3000)], LANDSCAPE);

  expect(onPreview).toEqual(onOriginal);
});

test('a face found before the photo was turned upright is turned with it', async () => {
  // Stored wide, shown tall: EXIF orientation 6 turns it a quarter clockwise.
  const portrait = { id: asset(2), width: 3000, height: 4000 };
  const found = [face([300, 450, 500, 650], 4000, 3000)];

  // Near the top left of the stored image, so near the top right once turned clockwise.
  expect(await focusOf(found, portrait, 6)).toEqual([0.817, 0.1]);
  expect(await focusOf(found, portrait, 8)).toEqual([0.183, 0.9]);

  expect(await focusOf(found, portrait)).toEqual(SUBJECT_FOCUS);
  expect(await focusOf(found, portrait, 1)).toEqual(SUBJECT_FOCUS);

  // Found on the upright preview, as Immich does: no turning needed.
  expect(await focusOf([face([500, 200, 600, 400], 1080, 1440)], portrait, 6)).toEqual([
    0.509, 0.208,
  ]);
});

test('no faces, or only empty boxes, leave the subject to set the focus', async () => {
  expect(await focusOf([], LANDSCAPE)).toEqual(SUBJECT_FOCUS);
  expect(await focusOf([face([500, 500, 500, 600]), face([1, 1, 2, 2], 0, 0)], LANDSCAPE)).toEqual(
    SUBJECT_FOCUS,
  );
});

// Answers like Immich 3.3.6: search with each photo's shown size, faces per asset, EXIF on the asset,
// and thumbnails: a dark one with a bright cat low down for the photo without faces.
const fakeImmich = (
  options: { facesStatus?: number; photos?: number; failing?: Record<string, number> } = {},
) => {
  const requests: string[] = [];
  const failing = options.failing ?? {};

  const faces: Record<string, ImmichFace[]> = {
    [asset(1)]: [face([1000, 100, 1200, 300])],
    [asset(2)]: [face([300, 450, 500, 650], 4000, 3000)],
    [asset(3)]: [],
  };

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );

    const id = url.searchParams.get('id') ?? '';

    requests.push(`${url.pathname}${url.search}`);

    if (url.pathname === '/api/albums') return Response.json([]);

    if (url.pathname === `/api/albums/${ALBUM}`) return Response.json({ order: 'asc' });

    if (url.pathname === '/api/search/metadata' && init?.method === 'POST') {
      return Response.json({
        assets: {
          items: [
            { id: asset(1), type: 'IMAGE', width: 4000, height: 3000, thumbhash: 'one' },
            { id: asset(2), type: 'IMAGE', width: 3000, height: 4000, thumbhash: 'two' },
            { id: asset(3), type: 'IMAGE', width: 4000, height: 3000, thumbhash: 'three' },
            ...Array.from({ length: Math.max(0, (options.photos ?? 3) - 3) }, (_, index) => ({
              id: asset(index + 4),
              type: 'IMAGE',
            })),
          ],
          nextPage: null,
        },
      });
    }

    if (url.pathname === '/api/faces') {
      const status = failing[id] || options.facesStatus;

      if (status) return new Response('{}', { status });

      return Response.json(faces[id] ?? []);
    }

    if (url.pathname === `/api/assets/${asset(2)}`) {
      return Response.json({ id: asset(2), exifInfo: { orientation: '6' } });
    }

    if (url.pathname === `/api/assets/${asset(3)}/thumbnail`) return new Response(catPhoto());

    return new Response('{}', { status: 404 });
  }) as typeof globalThis.fetch;

  return { fetch, requests, faces, failing };
};

const open = (where: string, fake: ReturnType<typeof fakeImmich>) =>
  openImmich({
    row: createMemorySecretRows({ immich: { url: 'http://immich.invalid', key: KEY } })('immich'),
    folder: where,
    fetch: fake.fetch,
  });

const asked = (requests: string[]) => requests.filter((path) => path.startsWith('/api/faces'));

test("an album's photos carry their faces' focus, kept on disk and never asked again", async () => {
  const where = await directory();
  const fake = fakeImmich();
  const immich = open(where, fake);
  const photos = await immich.assets(ALBUM);

  expect(photos).toEqual([
    { id: asset(1), focus: [0.764, 0.185] },
    { id: asset(2), focus: [0.817, 0.1] },
    { id: asset(3) },
  ]);
  expect(FramePhotosSchema.safeParse({ seconds: 30, order: 'album', photos }).success).toBe(true);

  expect(asked(fake.requests)).toHaveLength(3);
  expect(fake.requests.filter((path) => /^\/api\/assets\/[^/]+$/.test(path))).toEqual([
    `/api/assets/${asset(2)}`,
  ]);
  await immich.settled();
  expect(await readdir(where)).toContain(FACES_FILE);

  const withSubject = await immich.assets(ALBUM);

  expect(withSubject[2]?.focus?.[0]).toBeCloseTo(0.5, 1);
  expect(withSubject[2]?.focus?.[1]).toBeCloseTo(0.75, 1);

  const again = fakeImmich();

  expect(await open(where, again).assets(ALBUM)).toEqual(withSubject);
  expect(asked(again.requests)).toEqual([]);
  expect(again.requests.filter((path) => path.includes('/thumbnail'))).toEqual([]);
});

test("recent photos carry their faces' focus as album photos do", async () => {
  const immich = open(await directory(), fakeImmich());

  expect(await immich.recent()).toEqual([
    { id: asset(1), focus: [0.764, 0.185] },
    { id: asset(2), focus: [0.817, 0.1] },
    { id: asset(3) },
  ]);
  await immich.settled();
});

test('a key without face.read still lists the photos, and stops asking after the first refusal', async () => {
  // More photos than are asked about at once, so asking on after the refusal would show.
  const fake = fakeImmich({ facesStatus: 403, photos: 12 });
  const immich = open(await directory(), fake);

  expect(immich.facesRefused()).toBe(false);

  const photos = await immich.assets(ALBUM);

  expect(immich.facesRefused()).toBe(true);

  expect(photos).toEqual(Array.from({ length: 12 }, (_, index) => ({ id: asset(index + 1) })));
  expect(asked(fake.requests).length).toBeLessThanOrEqual(4);
  await immich.settled();
});

test('Settings learns at once that the key lacks face.read, and when it has it', async () => {
  const fake = fakeImmich({ facesStatus: 403 });
  const immich = open(await directory(), fake);

  expect((await immich.settings()).status).toEqual({ connected: true, albums: 0 });
  expect(immich.facesRefused()).toBe(true);
  expect(asked(fake.requests)).toEqual([`/api/faces?id=${asset(1)}`]);

  const granted = open(await directory(), fakeImmich());

  await granted.settings();
  expect(granted.facesRefused()).toBe(false);
});

test('one photo failing to answer is skipped, not the rest, and asked again less and less often', async () => {
  const fake = fakeImmich({ failing: { [asset(1)]: 500, [asset(2)]: 404 } });
  const time = clock();

  const cache = createFaceCache({
    folder: await directory(),
    client: fakeClient(fake),
    subject: async () => undefined,
  });

  const photos = [{ id: asset(1) }, { id: asset(2) }, { id: asset(3) }];
  const askedOf = (id: string) => fake.requests.filter((path) => path.endsWith(id)).length;

  await cache.focus(photos);
  await cache.settled();
  expect(cache.refused()).toBe(false);
  // The photo after them still has its answer: no faces and no subject, so the default.
  expect(await cache.focus(photos)).toEqual(new Map([[asset(3), [0.5, 0.4]]]));
  expect(askedOf(asset(1))).toBe(1);

  // An hour on they're asked again, then two hours after that, never sooner.
  for (const [wait, times] of [
    [30, 1],
    [30, 2],
    [60, 2],
    [60, 3],
  ] as const) {
    time.pass(wait * 60_000);
    await cache.focus(photos);
    await cache.settled();
    expect(askedOf(asset(1))).toBe(times);
  }

  fake.failing[asset(1)] = 0;
  time.pass(4 * 60 * 60_000);
  expect((await cache.focus(photos)).get(asset(1))).toEqual([0.764, 0.185]);
  await cache.settled();
});

test("a photo without faces is cropped around its subject, worked out once for the photo's look", async () => {
  const fake = fakeImmich();
  const time = clock();
  const looked: string[] = [];

  const cache = createFaceCache({
    folder: await directory(),
    client: fakeClient(fake),
    subject: async (id) => {
      looked.push(id);

      return [0.3, 0.7];
    },
  });

  const photo = { id: asset(3), thumbhash: 'three' };

  await cache.focus([photo]);
  await cache.settled();
  expect(await cache.focus([photo])).toEqual(new Map([[asset(3), [0.3, 0.7]]]));

  // Asked about faces again a day on, the subject is kept.
  time.pass(24 * 60 * 60_000);
  await cache.focus([photo]);
  await cache.settled();
  expect(asked(fake.requests)).toHaveLength(2);
  expect(looked).toEqual([asset(3)]);

  // Edited, its thumbnail changes, so its subject is worked out again.
  const edited = { ...photo, thumbhash: 'edited' };

  await cache.focus([edited]);
  await cache.settled();
  expect(looked).toEqual([asset(3), asset(3)]);
  expect(await cache.focus([edited])).toEqual(new Map([[asset(3), [0.3, 0.7]]]));

  fake.faces[asset(3)] = [face([0, 0, 144, 108])];
  time.pass(24 * 60 * 60_000);
  expect(await cache.focus([edited])).toEqual(new Map([[asset(3), [0.05, 0.05]]]));
  await cache.settled();
});

test("a photo with no subject that stands out, or one that can't be read, gets the default", async () => {
  const fake = fakeImmich();
  const time = clock();
  let tries = 0;

  const cache = createFaceCache({
    folder: await directory(),
    client: fakeClient(fake),
    subject: async (id) => {
      if (id === asset(3)) return undefined;

      tries++;
      throw new Error('Immich sent a photo that was too big or too slow.');
    },
  });

  const photos = [{ id: asset(3) }, { id: asset(5) }];

  await cache.focus(photos);
  await cache.settled();
  expect(await cache.focus(photos)).toEqual(
    new Map([
      [asset(3), [0.5, 0.4]],
      [asset(5), [0.5, 0.4]],
    ]),
  );

  time.pass(60 * 60_000);
  await cache.focus(photos);
  await cache.settled();
  expect(tries).toBe(1);
  time.pass(24 * 60 * 60_000);
  await cache.focus(photos);
  await cache.settled();
  expect(tries).toBe(2);
});

test('a photo without faces is asked about again a day later; one with faces is not', async () => {
  const where = await directory();
  const fake = fakeImmich();
  const time = clock();

  const cache = createFaceCache({
    folder: where,
    client: fakeClient(fake),
    subject: async () => undefined,
  });

  const photos = [{ id: asset(1), width: 4000, height: 3000 }, { id: asset(3) }];

  await cache.focus(photos);
  await cache.settled();
  expect(fake.requests).toHaveLength(2);

  time.pass(60 * 60_000);
  await cache.focus(photos);
  expect(fake.requests).toHaveLength(2);

  fake.faces[asset(3)] = [face([0, 0, 144, 108])];
  time.pass(24 * 60 * 60_000);
  expect(await cache.focus(photos)).toEqual(
    new Map([
      [asset(1), [0.764, 0.185]],
      [asset(3), [0.05, 0.05]],
    ]),
  );
  expect(fake.requests).toEqual([
    `/api/faces?id=${asset(1)}`,
    `/api/faces?id=${asset(3)}`,
    `/api/faces?id=${asset(3)}`,
  ]);
});

test('a slow Immich holds the list back only so long; its faces arrive by the next reading', async () => {
  const asked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  const cache = createFaceCache({
    folder: await directory(),
    client: {
      faces: async () => {
        asked.resolve();
        await release.promise;

        return [face([1000, 100, 1200, 300])];
      },
      orientation: async () => undefined,
    },
    subject: async () => undefined,
  });

  const photos = [{ id: asset(1), width: 4000, height: 3000 }];

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  const listed = cache.focus(photos);

  await asked.promise;
  expect(vi.getTimerCount()).toBe(1);
  vi.runOnlyPendingTimers();
  expect(await listed).toEqual(new Map());
  vi.useRealTimers();
  release.resolve();
  expect(await cache.focus(photos)).toEqual(new Map([[asset(1), [0.764, 0.185]]]));
  await cache.settled();
});

test('working out subjects never holds the list back, and a photo waiting for one has no focus', async () => {
  const release = Promise.withResolvers<undefined>();

  const cache = createFaceCache({
    folder: await directory(),
    client: fakeClient(fakeImmich()),
    subject: () => release.promise,
  });

  const started = performance.now();

  expect(await cache.focus([{ id: asset(3) }])).toEqual(new Map());
  expect(performance.now() - started).toBeLessThan(1000);
  release.resolve(undefined);
  await cache.settled();
});

function fakeClient(fake: ReturnType<typeof fakeImmich>) {
  const get = async (path: string) => {
    const answer = await fake.fetch(`http://immich.invalid${path}`);

    if (!answer.ok) throw new Error(`Immich answered ${answer.status}.`);

    return answer.json();
  };

  return {
    faces: async (id: string) => (await get(`/api/faces?id=${id}`)) as ImmichFace[],
    orientation: async () => undefined,
  };
}

function catPhoto() {
  const photo = paint(180, 240, (x, y) =>
    (x - 90) ** 2 + (y - 180) ** 2 <= 30 ** 2 ? [230, 200, 150] : [30, 30, 34],
  );

  return encodePng(photo);
}
