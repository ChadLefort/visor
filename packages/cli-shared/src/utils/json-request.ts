import type { Readable } from 'node:stream';

export const readJsonRequest = async (
  input: Readable,
  signal: AbortSignal,
  maxBytes: number,
): Promise<unknown> => {
  let size = 0;
  const chunks: Buffer[] = [];
  const abort = () => input.destroy(new Error('Request deadline exceeded'));

  signal.addEventListener('abort', abort, { once: true });

  try {
    signal.throwIfAborted();

    for await (const chunk of input) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);

      size += bytes.length;

      if (size > maxBytes) throw new Error('Request limit exceeded');

      chunks.push(bytes);
    }

    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    signal.removeEventListener('abort', abort);
  }
};
