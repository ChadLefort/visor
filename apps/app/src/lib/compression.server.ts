import { once } from 'node:events';
import { promisify } from 'node:util';
import { brotliCompress, constants, createBrotliCompress, createGzip, gzip } from 'node:zlib';

import type { BunFile } from 'bun';

type Encoding = 'br' | 'gzip';

const MIN_BYTES = 1024;

// Event streams aren't listed: each event has to reach the browser as soon as it's sent.
const COMPRESSIBLE = new Set([
  'application/javascript',
  'application/json',
  'application/manifest+json',
  'image/svg+xml',
  'text/css',
  'text/html',
  'text/javascript',
  'text/plain',
]);

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

// Build assets are compressed once, so they get a smaller setting; responses get a fast one.
// Quality 11 is a few percent smaller than 9 but takes half a second a chunk after each start.
const brotliOptions = (best: boolean) => ({
  params: { [constants.BROTLI_PARAM_QUALITY]: best ? 9 : 4 },
});

const encode = (bytes: Uint8Array, encoding: Encoding, best = false) =>
  encoding === 'br'
    ? brotliAsync(bytes, brotliOptions(best))
    : gzipAsync(bytes, { level: best ? 9 : 6 });

/** Brotli when the client takes it, else gzip; a zero q-value turns one off. */
export const acceptedEncoding = (header: string | null): Encoding | undefined => {
  const weights = new Map<string, number>();

  for (const part of (header ?? '').toLowerCase().split(',')) {
    const [name = '', ...params] = part.split(';').map((value) => value.trim());
    const quality = params.find((param) => param.startsWith('q='));

    weights.set(name, quality ? Number(quality.slice(2)) : 1);
  }

  const weight = (name: Encoding) => weights.get(name) ?? weights.get('*') ?? 0;

  if (weight('br') > 0) return 'br';

  if (weight('gzip') > 0) return 'gzip';
};

// A range or a HEAD answer has to match the bytes the plain response would send.
const compressible = (request: Request, response: Response) =>
  request.method !== 'HEAD' &&
  !request.headers.has('range') &&
  response.body !== null &&
  !response.headers.has('content-encoding') &&
  !response.headers.has('content-range') &&
  COMPRESSIBLE.has(
    (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '',
  );

const varied = (source: Headers) => {
  const headers = new Headers(source);

  headers.append('Vary', 'Accept-Encoding');

  return headers;
};

const concat = (chunks: Uint8Array[]) => {
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
};

// Flushing after each chunk keeps a streamed page arriving as it renders.
const compressStream = (
  head: Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array>,
  encoding: Encoding,
) => {
  const zlib = encoding === 'br' ? createBrotliCompress(brotliOptions(false)) : createGzip();
  const flush = encoding === 'br' ? constants.BROTLI_OPERATION_FLUSH : constants.Z_SYNC_FLUSH;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      zlib.on('data', (data: Buffer) => controller.enqueue(new Uint8Array(data)));
    },
    async pull(controller) {
      const chunk = head.shift() ?? (await reader.read()).value;

      if (!chunk) {
        zlib.end();
        await once(zlib, 'end');
        controller.close();

        return;
      }

      await new Promise<void>((resolve, reject) => {
        zlib.once('error', reject);
        zlib.write(chunk);
        zlib.flush(flush, () => {
          zlib.off('error', reject);
          resolve();
        });
      });
    },
    cancel(reason) {
      zlib.destroy();

      return reader.cancel(reason);
    },
  });
};

const reframe = (response: Response, body: BodyInit | null, headers: Headers) =>
  new Response(body, { status: response.status, statusText: response.statusText, headers });

/**
 * Compresses a response the client accepts compressed. A body is read until it passes 1 KB, so a
 * small one goes as it is and a long one streams compressed as it arrives.
 */
export const compressResponse = async (request: Request, response: Response) => {
  if (!compressible(request, response) || !response.body) return response;

  const headers = varied(response.headers);
  const encoding = acceptedEncoding(request.headers.get('accept-encoding'));
  const length = Number(headers.get('content-length') ?? MIN_BYTES);

  if (!encoding || length < MIN_BYTES) return reframe(response, response.body, headers);

  const reader = response.body.getReader();
  const head: Uint8Array[] = [];
  let size = 0;

  while (size < MIN_BYTES) {
    const { done, value } = await reader.read();

    if (done) return reframe(response, concat(head), headers);

    head.push(value);
    size += value.byteLength;
  }

  headers.delete('content-length');
  headers.set('content-encoding', encoding);

  return reframe(response, compressStream(head, reader, encoding), headers);
};

const assets = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

/** A hashed build asset. Its name changes with its content, so each is compressed once per encoding. */
export const assetResponse = async (
  request: Request,
  file: BunFile,
  security: Record<string, string>,
) => {
  const response = new Response(request.method === 'HEAD' ? null : file, {
    headers: {
      ...security,
      'Content-Type': file.type,
      'Content-Length': String(file.size),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });

  if (!compressible(request, response)) return response;

  const headers = varied(response.headers);
  const encoding = acceptedEncoding(request.headers.get('accept-encoding'));

  if (!encoding || !file.name || file.size < MIN_BYTES) return reframe(response, file, headers);

  const key = `${encoding} ${file.name}`;
  let encoded = assets.get(key);

  if (!encoded) {
    encoded = file
      .bytes()
      .then(async (bytes) => new Uint8Array(await encode(bytes, encoding, true)));
    assets.set(key, encoded);
    encoded.catch(() => assets.delete(key));
  }

  const bytes = await encoded;

  headers.set('Content-Encoding', encoding);
  headers.set('Content-Length', String(bytes.byteLength));

  return reframe(response, bytes, headers);
};
