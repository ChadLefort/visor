import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FramePhotosSchema } from '@visor/shared/frame';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import type { ImmichFace } from './client';
import { createFaceCache, faceFocus, FACES_FILE } from './faces';
import { openImmich } from './service';

const KEY = 'k'.repeat(43);
const ALBUM = '11111111-1111-4111-8111-111111111111';
const asset = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const folder = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-immich-faces-'));

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  return join(root, 'frame-photos');
};

// A face box in the pixels of the image it was found on.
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

test("one face's center is the focus, as shares of the photo", () => {
  expect(faceFocus([face([1000, 100, 1200, 300])], LANDSCAPE)).toEqual([0.764, 0.185]);
});

test('a big face counts more than a small one far behind it', () => {
  // A 400 by 400 face on the left and a 40 by 40 one on the right: 100 times the area.
  const focus = faceFocus([face([100, 300, 500, 700]), face([1300, 300, 1340, 340])], LANDSCAPE);

  expect(focus?.[0]).toBeCloseTo((300 * 100 + 1320) / 101 / 1440, 3);
  expect(focus?.[0]).toBeLessThan(0.25);
});

test('each face is read against the size of the image it was found on', () => {
  const onPreview = faceFocus([face([720, 540, 820, 640], 1440, 1080)], LANDSCAPE);
  const onOriginal = faceFocus([face([2000, 1500, 2278, 1778], 4000, 3000)], LANDSCAPE);

  expect(onPreview).toEqual(onOriginal);
});

test('a face found before the photo was turned upright is turned with it', () => {
  // Stored wide, shown tall: EXIF orientation 6 turns it a quarter clockwise.
  const portrait = { id: asset(2), width: 3000, height: 4000 };
  const found = [face([300, 450, 500, 650], 4000, 3000)];

  // Near the top left of the stored image, so near the top right once turned clockwise.
  expect(faceFocus(found, portrait, 6)).toEqual([0.817, 0.1]);
  expect(faceFocus(found, portrait, 8)).toEqual([0.183, 0.9]);

  // Turned, but no orientation says which way: better no focus than a wrong one.
  expect(faceFocus(found, portrait)).toBeUndefined();
  expect(faceFocus(found, portrait, 1)).toBeUndefined();

  // Found on the upright preview, as Immich does: no turning needed.
  expect(faceFocus([face([500, 200, 600, 400], 1080, 1440)], portrait, 6)).toEqual([0.509, 0.208]);
});

test('no faces, or only empty boxes, leave the focus out', () => {
  expect(faceFocus([], LANDSCAPE)).toBeUndefined();
  expect(
    faceFocus([face([500, 500, 500, 600]), face([1, 1, 2, 2], 0, 0)], LANDSCAPE),
  ).toBeUndefined();
});

// Answers like Immich 3.3.6: search with each photo's shown size, faces per asset, EXIF on the asset.
const fakeImmich = (options: { facesStatus?: number; photos?: number } = {}) => {
  const requests: string[] = [];

  const faces: Record<string, ImmichFace[]> = {
    [asset(1)]: [face([1000, 100, 1200, 300])],
    [asset(2)]: [face([300, 450, 500, 650], 4000, 3000)],
    [asset(3)]: [],
  };

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    requests.push(`${url.pathname}${url.search}`);

    if (url.pathname === `/api/albums/${ALBUM}`) return Response.json({ order: 'asc' });

    if (url.pathname === '/api/search/metadata' && init?.method === 'POST')
      return Response.json({
        assets: {
          items: [
            { id: asset(1), type: 'IMAGE', width: 4000, height: 3000 },
            { id: asset(2), type: 'IMAGE', width: 3000, height: 4000 },
            { id: asset(3), type: 'IMAGE', width: 4000, height: 3000 },
            ...Array.from({ length: Math.max(0, (options.photos ?? 3) - 3) }, (_, index) => ({
              id: asset(index + 4),
              type: 'IMAGE',
            })),
          ],
          nextPage: null,
        },
      });

    if (url.pathname === '/api/faces') {
      if (options.facesStatus) return new Response('{}', { status: options.facesStatus });

      return Response.json(faces[url.searchParams.get('id') ?? ''] ?? []);
    }

    if (url.pathname === `/api/assets/${asset(2)}`)
      return Response.json({ id: asset(2), exifInfo: { orientation: '6' } });

    return new Response('{}', { status: 404 });
  }) as typeof globalThis.fetch;

  return { fetch, requests, faces };
};

const open = (where: string, fake: ReturnType<typeof fakeImmich>) =>
  openImmich({
    row: createMemorySecretRows({ immich: { url: 'http://immich.invalid', key: KEY } })('immich'),
    folder: where,
    fetch: fake.fetch,
  });

test("an album's photos carry their faces' focus, kept on disk and never asked again", async () => {
  const where = await folder();
  const fake = fakeImmich();
  const photos = await open(where, fake).assets(ALBUM);

  expect(photos).toEqual([
    { id: asset(1), focus: [0.764, 0.185] },
    { id: asset(2), focus: [0.817, 0.1] },
    { id: asset(3) },
  ]);
  expect(FramePhotosSchema.safeParse({ seconds: 30, order: 'album', photos }).success).toBe(true);

  const asked = (requests: string[]) => requests.filter((path) => path.startsWith('/api/faces'));

  expect(asked(fake.requests)).toHaveLength(3);
  // Only the photo whose face was found turned needed its orientation.
  expect(fake.requests.filter((path) => path.startsWith('/api/assets/'))).toEqual([
    `/api/assets/${asset(2)}`,
  ]);
  expect(await readdir(where)).toContain(FACES_FILE);

  // Another start reads them back from disk.
  const again = fakeImmich();

  expect(await open(where, again).assets(ALBUM)).toEqual(photos);
  expect(asked(again.requests)).toEqual([]);
});

test("recent photos carry their faces' focus as album photos do", async () => {
  expect(await open(await folder(), fakeImmich()).recent()).toEqual([
    { id: asset(1), focus: [0.764, 0.185] },
    { id: asset(2), focus: [0.817, 0.1] },
    { id: asset(3) },
  ]);
});

test('a key without face.read still lists the photos, and stops asking after the first refusal', async () => {
  // More photos than are asked about at once, so asking on after the refusal would show.
  const fake = fakeImmich({ facesStatus: 403, photos: 12 });
  const immich = open(await folder(), fake);

  expect(immich.facesRefused()).toBe(false);

  const photos = await immich.assets(ALBUM);

  expect(immich.facesRefused()).toBe(true);

  expect(photos).toEqual(Array.from({ length: 12 }, (_, index) => ({ id: asset(index + 1) })));
  expect(fake.requests.filter((path) => path.startsWith('/api/faces')).length).toBeLessThanOrEqual(
    4,
  );
});

test('a photo without faces is asked about again a day later; one with faces is not', async () => {
  const where = await folder();
  const fake = fakeImmich();
  const time = { now: 1_000_000 };
  const cache = createFaceCache({ folder: where, client: fakeClient(fake), now: () => time.now });
  const photos = [{ id: asset(1), width: 4000, height: 3000 }, { id: asset(3) }];

  await cache.focus(photos);
  expect(fake.requests).toHaveLength(2);

  time.now += 60 * 60_000;
  await cache.focus(photos);
  expect(fake.requests).toHaveLength(2);

  fake.faces[asset(3)] = [face([0, 0, 144, 108])];
  time.now += 24 * 60 * 60_000;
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
  const release = Promise.withResolvers<void>();

  const cache = createFaceCache({
    folder: await folder(),
    budgetMs: 20,
    client: {
      faces: async () => {
        await release.promise;

        return [face([1000, 100, 1200, 300])];
      },
      orientation: async () => undefined,
    },
  });

  const photos = [{ id: asset(1), width: 4000, height: 3000 }];

  expect(await cache.focus(photos)).toEqual(new Map());
  release.resolve();
  expect(await cache.focus(photos)).toEqual(new Map([[asset(1), [0.764, 0.185]]]));
});

// The fake's faces and orientation without the rest of the connector.
function fakeClient(fake: ReturnType<typeof fakeImmich>) {
  const get = async (path: string) => (await fake.fetch(`http://immich.invalid${path}`)).json();

  return {
    faces: async (id: string) => (await get(`/api/faces?id=${id}`)) as ImmichFace[],
    orientation: async () => undefined,
  };
}
