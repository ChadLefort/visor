import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

import { configure, getConfig, type LogRecord } from '@logtape/logtape';
import { FRAME_LIMITS, FRAME_RECENT_PHOTOS } from '@visor/shared/frame';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import { applyImmichUpdate, parseImmichUpdate } from './config';
import { createPhotoCache, PHOTO_CACHE_CONTROL, photoTag } from './photos';
import { openImmich } from './service';

const KEY = 'k'.repeat(43);
const URL_ = 'http://immich.invalid:2283';
const ALBUM = '11111111-1111-4111-8111-111111111111';
const asset = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const folder = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-immich-'));

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  return join(root, 'frame-photos');
};

// A plain RGB PNG of one color, so tests make their own photos.
const png = (width: number, height: number) => {
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    const sum = Buffer.alloc(4);

    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));

    return Buffer.concat([length, body, sum]);
  };

  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);

  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 120)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));

  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', pixels),
      chunk('IEND', new Uint8Array()),
    ]),
  );
};

// Answers like Immich's API and records each request's path and key.
const fakeImmich = (options: { status?: number; preview?: Uint8Array<ArrayBuffer> } = {}) => {
  const requests: { path: string; key: string | null; body?: unknown }[] = [];
  const preview = options.preview ?? png(1920, 1440);

  const assets = [
    { id: asset(1), type: 'IMAGE', localDateTime: '2026-01-01T10:00:00' },
    { id: asset(2), type: 'VIDEO', localDateTime: '2026-01-02T10:00:00' },
    { id: asset(3), type: 'IMAGE', localDateTime: '2026-01-03T10:00:00' },
    { id: asset(4), type: 'IMAGE', localDateTime: '2026-01-04T10:00:00', isTrashed: true },
    { id: '../../etc/passwd', type: 'IMAGE', localDateTime: '2026-01-05T10:00:00' },
  ];

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;

    requests.push({
      path: `${url.pathname}${url.search}`,
      key: new Headers(init?.headers).get('x-api-key'),
      ...(body === undefined ? {} : { body }),
    });

    if (options.status) return new Response('{}', { status: options.status });

    if (url.pathname === '/api/albums')
      return Response.json([
        { id: ALBUM, albumName: 'Wall', assetCount: 3 },
        { id: asset(99), albumName: 'Beach', assetCount: 12 },
      ]);

    if (url.pathname === `/api/albums/${ALBUM}`)
      return Response.json({ order: 'asc', assetCount: 5 });

    // Immich 2 and later list an album's photos only through search; it pages and filters by type.
    if (url.pathname === '/api/search/metadata' && init?.method === 'POST')
      return Response.json({
        assets: { items: assets.filter(({ type }) => type === 'IMAGE'), nextPage: null },
      });

    if (url.pathname.endsWith('/thumbnail') && url.searchParams.get('size') === 'preview')
      return new Response(preview, { headers: { 'content-type': 'image/png' } });

    return new Response('{}', { status: 404 });
  }) as typeof globalThis.fetch;

  return { fetch, requests };
};

const connected = async (fake = fakeImmich()) => {
  const immich = openImmich({
    row: createMemorySecretRows({ immich: { url: URL_, key: KEY } })('immich'),
    folder: await folder(),
    fetch: fake.fetch,
  });

  return { immich, fake };
};

test('saving keeps the key at the same address, drops it for another, and removes it', () => {
  const saved = { url: URL_, key: KEY };

  expect(applyImmichUpdate(saved, parseImmichUpdate({ url: `${URL_}/photos` }))).toEqual(saved);
  expect(applyImmichUpdate(saved, parseImmichUpdate({ url: 'http://other.invalid' }))).toEqual({
    url: 'http://other.invalid',
  });
  expect(applyImmichUpdate(saved, { url: URL_, key: ` ${KEY}2 ` })).toEqual({
    url: URL_,
    key: `${KEY}2`,
  });
  expect(applyImmichUpdate(saved, parseImmichUpdate({ remove: true }))).toEqual({});
  expect(() => parseImmichUpdate({ url: URL_, key: 'short' })).toThrow();
});

test('the settings view says a key is saved without ever holding it', async () => {
  const { immich } = await connected();
  const view = await immich.settings();

  expect(view).toEqual({ url: URL_, keySet: true, status: { connected: true, albums: 2 } });
  expect(JSON.stringify(view)).not.toContain(KEY);

  const rejected = openImmich({
    row: createMemorySecretRows({ immich: { url: URL_, key: KEY } })('immich'),
    folder: await folder(),
    fetch: fakeImmich({ status: 403 }).fetch,
  });

  const refused = await rejected.settings();

  expect(refused.status).toEqual({
    connected: false,
    error: 'The Immich API key needs the album.read, asset.read and asset.view permissions.',
  });
  expect(JSON.stringify(refused)).not.toContain(KEY);
  expect(await rejected.save({ remove: true })).toEqual({ keySet: false });
});

test('albums are listed by name, and an album gives its photos in order without videos', async () => {
  const { immich, fake } = await connected();

  expect(await immich.albums()).toEqual([
    { id: asset(99), name: 'Beach', count: 12 },
    { id: ALBUM, name: 'Wall', count: 3 },
  ]);
  expect(await immich.assets(ALBUM)).toEqual([{ id: asset(1) }, { id: asset(3) }]);

  // Each photo's faces are asked about after the search.
  const search = fake.requests.findLast(({ path }) => path.startsWith('/api/search/metadata'));

  expect(search?.body).toEqual({
    albumIds: [ALBUM],
    type: 'IMAGE',
    size: 250,
    page: 1,
    order: 'asc',
  });
  expect(fake.requests.every(({ key }) => key === KEY)).toBe(true);
  await expect(immich.assets('../albums')).rejects.toMatchObject({ code: 'not-found' });
});

test('a big album is capped at what the frame holds', async () => {
  const many = Array.from({ length: FRAME_LIMITS.photos + 20 }, (_, n) => ({
    id: asset(n),
    type: 'IMAGE',
    fileCreatedAt: `2026-01-01T00:00:${String(n).padStart(4, '0')}`,
  }));

  const pages: unknown[] = [];

  // An album with no order of its own, whose photos Immich gives newest first, a page at a time.
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).endsWith('/api/search/metadata')) return Response.json({});

    const { page, size, order } = JSON.parse(String(init?.body)) as Record<string, number | string>;
    const sorted = order === 'desc' ? [...many].reverse() : many;
    const start = (Number(page) - 1) * Number(size);

    pages.push(page);

    return Response.json({
      assets: {
        items: sorted.slice(start, start + Number(size)),
        nextPage: start + Number(size) < sorted.length ? String(Number(page) + 1) : null,
      },
    });
  }) as typeof globalThis.fetch;

  const immich = openImmich({
    row: createMemorySecretRows({ immich: { url: URL_, key: KEY } })('immich'),
    folder: await folder(),
    fetch,
  });

  const photos = await immich.assets(ALBUM);

  expect(photos).toHaveLength(FRAME_LIMITS.photos);
  expect(photos[0]?.id).toBe(asset(FRAME_LIMITS.photos + 19));
  // The cap fills in two pages of 250, so the third is never asked for.
  expect(pages).toEqual([1, 2]);
});

test("recent photos are the library's newest on its timeline, and only so many", async () => {
  const bodies: unknown[] = [];

  // Newest first, with a video, a trashed photo and photos Immich keeps off the timeline among them.
  const items = [
    { id: asset(1), type: 'VIDEO' },
    { id: asset(2), type: 'IMAGE', isTrashed: true },
    { id: asset(3), type: 'IMAGE', visibility: 'archive' },
    { id: asset(4), type: 'IMAGE', isArchived: true },
    { id: asset(5), type: 'IMAGE', visibility: 'locked' },
    ...Array.from({ length: FRAME_RECENT_PHOTOS + 10 }, (_, n) => ({
      id: asset(n + 10),
      type: 'IMAGE',
      visibility: 'timeline',
    })),
  ];

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).endsWith('/api/search/metadata')) return Response.json([]);

    bodies.push(JSON.parse(String(init?.body)));

    return Response.json({ assets: { items, nextPage: '2' } });
  }) as typeof globalThis.fetch;

  const immich = openImmich({
    row: createMemorySecretRows({ immich: { url: URL_, key: KEY } })('immich'),
    folder: await folder(),
    fetch,
  });

  const photos = await immich.recent();

  expect(photos).toHaveLength(FRAME_RECENT_PHOTOS);
  expect(photos[0]).toEqual({ id: asset(10) });
  // One page holds enough, so the next is never asked for.
  expect(bodies).toEqual([
    {
      visibility: 'timeline',
      withDeleted: false,
      order: 'desc',
      type: 'IMAGE',
      size: 250,
      page: 1,
    },
  ]);
});

test("a key that can't search is refused clearly, until one that can lists photos", async () => {
  let canSearch = false;

  const fetch = (async (input: RequestInfo | URL) => {
    if (!String(input).endsWith('/api/search/metadata')) return Response.json([]);

    if (!canSearch) return new Response('{}', { status: 403 });

    return Response.json({ assets: { items: [{ id: asset(1), type: 'IMAGE' }] } });
  }) as typeof globalThis.fetch;

  const immich = openImmich({
    row: createMemorySecretRows({ immich: { url: URL_, key: KEY } })('immich'),
    folder: await folder(),
    fetch,
  });

  expect(immich.searchRefused()).toBe(false);
  await expect(immich.recent()).rejects.toThrow(
    'The Immich API key needs the asset.read permission to list photos.',
  );
  expect(immich.searchRefused()).toBe(true);

  canSearch = true;
  expect(await immich.recent()).toEqual([{ id: asset(1) }]);
  expect(immich.searchRefused()).toBe(false);
});

test('a photo is a JPEG that fits inside 1280 by 800, cached on disk with a strong ETag for good', async () => {
  const { immich, fake } = await connected();
  const first = await immich.photo(asset(1));

  expect(first.status).toBe(200);
  expect(first.headers.get('content-type')).toBe('image/jpeg');
  expect(first.headers.get('cache-control')).toBe(PHOTO_CACHE_CONTROL);
  expect(first.headers.get('etag')).toBe(photoTag(asset(1)));
  expect(photoTag(asset(1))).toMatch(/^"[^"]+-1280x800-q80"$/);

  const bytes = new Uint8Array(await first.arrayBuffer());
  const size = await new Bun.Image(bytes).metadata();

  expect(size).toMatchObject({ format: 'jpeg', width: 1067, height: 800 });

  const again = await immich.photo(asset(1));

  expect(new Uint8Array(await again.arrayBuffer())).toEqual(bytes);
  expect(fake.requests.filter(({ path }) => path.includes('/thumbnail'))).toEqual([
    { path: `/api/assets/${asset(1)}/thumbnail?size=preview`, key: KEY },
  ]);

  const unchanged = await immich.photo(asset(1), undefined, photoTag(asset(1)));

  expect(unchanged.status).toBe(304);
  expect(unchanged.headers.get('etag')).toBe(photoTag(asset(1)));
});

test('a small photo keeps its size, and a bad id never reaches Immich or the disk', async () => {
  const { immich, fake } = await connected(fakeImmich({ preview: png(640, 480) }));

  const small = await immich.photo(asset(5));

  expect(await new Bun.Image(new Uint8Array(await small.arrayBuffer())).metadata()).toMatchObject({
    width: 640,
    height: 480,
  });

  await expect(immich.photo('../../secrets')).rejects.toMatchObject({ code: 'not-found' });
  expect(fake.requests.some(({ path }) => path.includes('secrets'))).toBe(false);
});

test('the disk cache drops the least recently shown photos past its cap', async () => {
  const where = await folder();
  const previews: string[] = [];

  const cache = createPhotoCache({
    folder: where,
    maxBytes: 1,
    preview: async (id) => {
      previews.push(id);

      return png(64, 64);
    },
  });

  await cache.read(asset(1));
  expect(await readdir(where)).toHaveLength(1);

  const old = new Date(Date.now() - 60_000);

  await utimes(join(where, (await readdir(where))[0] ?? ''), old, old);
  await cache.read(asset(2));

  // One photo is over a one-byte cap, so only the newest stays.
  const left = await readdir(where);

  expect(left).toEqual([`${asset(2)}-1280x800.jpg`]);
  expect((await stat(join(where, left[0] ?? ''))).size).toBeGreaterThan(0);

  await cache.read(asset(1));
  expect(previews).toEqual([asset(1), asset(2), asset(1)]);
});

test("a portrait photo fits the screen's height, and photos made at an older size go", async () => {
  const where = await folder();

  await mkdir(where, { recursive: true });
  await writeFile(join(where, `${asset(9)}-w1280.jpg`), 'older size');

  const cache = createPhotoCache({ folder: where, preview: async () => png(900, 1600) });
  const bytes = await cache.read(asset(3));

  expect(await new Bun.Image(bytes).metadata()).toMatchObject({ width: 450, height: 800 });
  expect(await readdir(where)).toEqual([`${asset(3)}-1280x800.jpg`]);
});

test('a broken preview is refused without logging the key', async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'immich'], sinks: ['capture'], lowestLevel: 'debug' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  cleanup.push(async () => {
    if (logging) await configure({ ...logging, reset: true });
  });

  const { immich } = await connected(
    fakeImmich({ preview: new TextEncoder().encode('not an image') }),
  );

  await expect(immich.photo(asset(1))).rejects.toMatchObject({ code: 'unavailable' });
  expect(records.length).toBeGreaterThan(0);
  expect(
    JSON.stringify(records.map(({ message, properties }) => [message, properties])),
  ).not.toContain(KEY);
});

test('a new address clears the cached photos', async () => {
  const where = await folder();
  const fake = fakeImmich();

  const immich = openImmich({
    row: createMemorySecretRows({ immich: { url: URL_, key: KEY } })('immich'),
    folder: where,
    fetch: fake.fetch,
  });

  await immich.photo(asset(1));
  expect(await readdir(where)).toHaveLength(1);
  await immich.save({ url: 'http://other.invalid', key: KEY });
  expect(await readdir(where).catch(() => [])).toHaveLength(0);
});

test('a redirect is refused, so the key never reaches another server', async () => {
  const seen: (string | null)[] = [];

  const elsewhere = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      seen.push(request.headers.get('x-api-key'));

      return Response.json([]);
    },
  });

  const redirecting = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => Response.redirect(`http://127.0.0.1:${elsewhere.port}/api/albums`, 302),
  });

  cleanup.push(
    () => elsewhere.stop(true),
    () => redirecting.stop(true),
  );

  const immich = openImmich({
    row: createMemorySecretRows({
      immich: { url: `http://127.0.0.1:${redirecting.port}`, key: KEY },
    })('immich'),
    folder: await folder(),
  });

  await expect(immich.albums()).rejects.toMatchObject({ code: 'unavailable' });
  expect((await immich.settings()).status?.error).toBe(
    'Immich redirected Visor elsewhere. Use the address Immich finally opens at.',
  );
  expect(seen).toEqual([]);
});
