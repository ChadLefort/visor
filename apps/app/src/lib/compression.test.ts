import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

import { acceptedEncoding, assetResponse, compressResponse } from './compression.server';

const large = JSON.stringify({ items: Array.from({ length: 300 }, (_, id) => ({ id })) });

const get = (headers: Record<string, string> = {}, method = 'GET') =>
  new Request('http://127.0.0.1/api/dashboard', { method, headers });

const jsonResponse = (body = large) =>
  new Response(body, { headers: { 'Content-Type': 'application/json' } });

test('prefers Brotli, falls back to gzip and honours zero q-values', () => {
  expect(acceptedEncoding('gzip, deflate, br, zstd')).toBe('br');
  expect(acceptedEncoding('gzip, br;q=0')).toBe('gzip');
  expect(acceptedEncoding('*')).toBe('br');
  expect(acceptedEncoding('*, br;q=0, gzip;q=0')).toBeUndefined();
  expect(acceptedEncoding('identity')).toBeUndefined();
  expect(acceptedEncoding(null)).toBeUndefined();
});

test('compresses a large JSON body in the encoding the client takes', async () => {
  const brotli = await compressResponse(get({ 'accept-encoding': 'br' }), jsonResponse());

  expect(brotli.headers.get('content-encoding')).toBe('br');
  expect(brotli.headers.get('vary')).toBe('Accept-Encoding');
  expect(brotliDecompressSync(await brotli.bytes()).toString()).toBe(large);

  const gzip = await compressResponse(get({ 'accept-encoding': 'gzip' }), jsonResponse());

  expect(gzip.headers.get('content-encoding')).toBe('gzip');
  expect(gunzipSync(await gzip.bytes()).toString()).toBe(large);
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

test('sends small bodies, event streams, ranges, HEAD and encoded bodies as they are', async () => {
  const accepts = { 'accept-encoding': 'br, gzip' };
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

  const encoded = jsonResponse();

  encoded.headers.set('Content-Encoding', 'gzip');
  expect(await compressResponse(get(accepts), encoded)).toBe(encoded);

  const plain = await compressResponse(get(), jsonResponse());

  expect(plain.headers.get('content-encoding')).toBeNull();
  expect(plain.headers.get('vary')).toBe('Accept-Encoding');
  expect(await plain.text()).toBe(large);
});

test('compresses a build asset once and serves the same bytes after', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-assets-'));
  const path = join(folder, 'index-abc123.js');

  try {
    await writeFile(path, `export const values = ${large};`);

    const request = get({ 'accept-encoding': 'br' });
    const first = await assetResponse(request, Bun.file(path), {});

    // The cached copy wins over the file even if it somehow changed.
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
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
