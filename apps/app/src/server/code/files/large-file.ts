import { readSync } from 'node:fs';
import type { Stats } from 'node:fs';

import type { CodeFile } from '@visor/shared/code/code';

import type { Handle } from '~/server/files/access';

import { MAX_FILE_SIZE } from './revision';
import {
  BINARY_FILE,
  BINARY_SNIFF_BYTES,
  markedEncoding,
  NOT_UTF8,
  UTF8,
  WINDOWS_1252,
} from './text-encoding';
import type { FileEncoding } from './text-encoding';

// Past this a tab costs too much memory to hold.
const MAX_VIEW_BYTES = 50 * 1024 * 1024;

const OVER_LIMIT = 'This file is over 50 MB, so it is not shown.';

export const TOO_BIG_TO_SAVE = `Visor can only save files up to ${MAX_FILE_SIZE}.`;

const stampOf = ({ size, mtimeMs }: Stats) => `${size}-${mtimeMs}`;

const CHUNK_BYTES = 64 * 1024;

async function* chunksOf(handle: Handle) {
  for (let position = 0; ;) {
    const buffer = new Uint8Array(CHUNK_BYTES);

    const bytesRead = readSync(
      handle.fd,
      buffer,
      0,
      Math.min(CHUNK_BYTES, MAX_VIEW_BYTES + 1 - position),
      position,
    );

    if (!bytesRead) return;

    position += bytesRead;

    if (position > MAX_VIEW_BYTES) throw new Error(OVER_LIMIT);

    yield buffer.subarray(0, bytesRead);
  }
}

async function* closingAfter(handle: Handle) {
  try {
    yield* chunksOf(handle);
  } finally {
    handle.close();
  }
}

const streamOf = (handle: Handle) => {
  const chunks = closingAfter(handle);

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const { done, value } = await chunks.next();

      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    cancel: async () => {
      await chunks.return(undefined);
    },
  });
};

const firstBytes = async (handle: Handle) => {
  const buffer = new Uint8Array(BINARY_SNIFF_BYTES);
  const bytesRead = readSync(handle.fd, buffer, 0, buffer.length, 0);

  return buffer.subarray(0, bytesRead);
};

export const largeFileHeader = async (handle: Handle, path: string) => {
  const info = await handle.stat();
  const { size } = info;

  if (size > MAX_VIEW_BYTES) return { path, size, unavailable: OVER_LIMIT };

  const first = await firstBytes(handle);

  if (!markedEncoding(first) && first.includes(0)) return { path, size, unavailable: BINARY_FILE };

  return {
    path,
    size,
    unavailable: `This file is over ${MAX_FILE_SIZE}, so only the Code view shows it.`,
    largeStamp: stampOf(info),
  };
};

const isUtf8Tail = (decoder: TextDecoder, chunk?: Uint8Array) => {
  try {
    decoder.decode(chunk, { stream: Boolean(chunk) });

    return true;
  } catch {
    return false;
  }
};

const scanEncoding = async (handle: Handle): Promise<FileEncoding | undefined> => {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let utf8 = true;
  let nul = false;

  for await (const chunk of chunksOf(handle)) {
    nul ||= chunk.includes(0);
    utf8 &&= isUtf8Tail(decoder, chunk);
  }

  if (utf8 && isUtf8Tail(decoder)) return UTF8;

  return nul ? undefined : WINDOWS_1252;
};

const quoted = (text: string) => JSON.stringify(text).slice(1, -1);

const jsonStream = (handle: Handle, label: string, fields: Record<string, unknown>) => {
  const decoder = new TextDecoder(label);
  const encoder = new TextEncoder();
  const opening = encoder.encode(`${JSON.stringify(fields).slice(0, -1)},"text":"`);

  return streamOf(handle).pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      start: (out) => out.enqueue(opening),
      transform: (chunk, out) =>
        out.enqueue(encoder.encode(quoted(decoder.decode(chunk, { stream: true })))),
      flush: (out) => out.enqueue(encoder.encode(`${quoted(decoder.decode())}"}`)),
    }),
  );
};

export const largeFileBody = async (
  handle: Handle,
  path: string,
): Promise<CodeFile | ReadableStream<Uint8Array>> => {
  const info = await handle.stat();
  const { size } = info;

  if (size > MAX_VIEW_BYTES) return { path, size, unavailable: OVER_LIMIT };

  const first = await firstBytes(handle);
  const marked = markedEncoding(first);
  const encoding = marked ?? (first.includes(0) ? undefined : await scanEncoding(handle));

  if (!encoding) return { path, size, unavailable: BINARY_FILE };

  const { label, name } = encoding;

  return jsonStream(handle, label, {
    path,
    size,
    revision: stampOf(info),
    large: true,
    refused: name ? NOT_UTF8 : TOO_BIG_TO_SAVE,
    ...(name ? { encoding: name } : {}),
  });
};
