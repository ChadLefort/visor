import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from 'node:zlib';

import { assetResponse, compressResponse } from './compression.server';

const large = JSON.stringify({ items: Array.from({ length: 300 }, (_, id) => ({ id })) });

const get = (headers: Record<string, string> = {}, method = 'GET') =>
  new Request('http://127.0.0.1/api/dashboard', { method, headers });

const jsonResponse = (body = large) =>
  new Response(body, { headers: { 'Content-Type': 'application/json' } });

const decompress = { zstd: zstdDecompressSync, br: brotliDecompressSync, gzip: gunzipSync };

test('takes zstd only when named, then Brotli, then gzip, and honours q-values', async () => {
  for (const [accepts, encoding] of [
    ['gzip, deflate, br, zstd', 'zstd'],
    ['gzip, deflate, br', 'br'],
    ['gzip, br;q=0', 'gzip'],
    ['gzip;q=1, br;q=0.5, zstd;q=0.2', 'gzip'],
    ['*', 'br'],
    ['*, br;q=0, gzip;q=0', null],
    ['identity', null],
    [undefined, null],
  ] as const) {
    const response = await compressResponse(
      get(accepts === undefined ? {} : { 'accept-encoding': accepts }),
      jsonResponse(),
    );

    expect(response.headers.get('content-encoding')).toBe(encoding);
  }
});

test('compresses a large JSON body in the encoding the client takes and adds Vary once', async () => {
  for (const encoding of ['zstd', 'br', 'gzip'] as const) {
    const response = await compressResponse(
      get({ 'accept-encoding': encoding }),
      new Response(large, { headers: { 'Content-Type': 'application/json', Vary: 'Origin' } }),
    );

    expect(response.headers.get('content-encoding')).toBe(encoding);
    expect(response.headers.get('vary')).toBe('Origin, Accept-Encoding');
    expect(decompress[encoding](await response.bytes()).toString()).toBe(large);
  }

  const varied = await compressResponse(
    get({ 'accept-encoding': 'br' }),
    new Response(large, {
      headers: { 'Content-Type': 'application/json', Vary: 'Accept-Encoding' },
    }),
  );

  expect(varied.headers.get('vary')).toBe('Accept-Encoding');
});

test('streams a long body compressed chunk by chunk', async () => {
  const chunks = ['<!doctype html>', '<p>'.repeat(500), '</p>'.repeat(500)];

  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks.shift();

      if (chunk === undefined) controller.close();
      else controller.enqueue(new TextEncoder().encode(chunk));
    },
  });

  const response = await compressResponse(
    get({ 'accept-encoding': 'gzip' }),
    new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
  );

  expect(response.headers.get('content-encoding')).toBe('gzip');
  expect(gunzipSync(await response.bytes()).toString()).toBe(
    `<!doctype html>${'<p>'.repeat(500)}${'</p>'.repeat(500)}`,
  );
});

test('sends small bodies, event streams, ranges, HEAD, 304 and encoded bodies as they are', async () => {
  const accepts = { 'accept-encoding': 'zstd, br, gzip' };
  const small = await compressResponse(get(accepts), jsonResponse('{"ok":true}'));

  expect(small.headers.get('content-encoding')).toBeNull();
  expect(small.headers.get('vary')).toBe('Accept-Encoding');
  expect(await small.text()).toBe('{"ok":true}');

  const stream = jsonResponse('data: ready\n\n'.repeat(200));

  stream.headers.set('Content-Type', 'text/event-stream');
  expect(await compressResponse(get(accepts), stream)).toBe(stream);

  const ranged = jsonResponse();

  expect(await compressResponse(get({ ...accepts, range: 'bytes=0-10' }), ranged)).toBe(ranged);

  const head = jsonResponse();

  expect(await compressResponse(get(accepts, 'HEAD'), head)).toBe(head);

  const notModified = new Response(null, { status: 304 });

  expect(await compressResponse(get(accepts), notModified)).toBe(notModified);

  const encoded = jsonResponse();

  encoded.headers.set('Content-Encoding', 'gzip');
  expect(await compressResponse(get(accepts), encoded)).toBe(encoded);

  const plain = await compressResponse(get(), jsonResponse());

  expect(plain.headers.get('content-encoding')).toBeNull();
  expect(plain.headers.get('vary')).toBe('Accept-Encoding');
  expect(await plain.text()).toBe(large);
});

test('compresses a build asset once and serves the same bytes after', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-assets-'));
  const path = join(directory, 'index-abc123.js');

  try {
    await writeFile(path, `export const values = ${large};`);

    const request = get({ 'accept-encoding': 'br' });
    const first = await assetResponse(request, Bun.file(path), {});

    await writeFile(path, 'changed'.repeat(500));

    const second = await assetResponse(request, Bun.file(path), {});
    const bytes = await first.bytes();

    expect(first.headers.get('content-encoding')).toBe('br');
    expect(first.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(first.headers.get('content-length')).toBe(String(bytes.byteLength));
    expect(brotliDecompressSync(bytes).toString()).toBe(`export const values = ${large};`);
    expect(await second.bytes()).toEqual(bytes);
    expect((await assetResponse(get(), Bun.file(path), {})).headers.get('content-encoding')).toBe(
      null,
    );

    const zstd = await assetResponse(get({ 'accept-encoding': 'zstd' }), Bun.file(path), {});

    expect(zstd.headers.get('content-encoding')).toBe('zstd');
    expect(zstdDecompressSync(await zstd.bytes()).toString()).toBe('changed'.repeat(500));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
