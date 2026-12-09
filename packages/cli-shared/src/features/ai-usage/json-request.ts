import type { Readable } from 'node:stream';

import {
  PROVIDER_USAGE_REQUEST_MAX_BYTES,
  ProviderUsageRequestSchema,
} from '@visor/shared/models/provider-usage';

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
      const raw: unknown = chunk;

      if (!Buffer.isBuffer(raw) && typeof raw !== 'string' && !(raw instanceof Uint8Array)) {
        throw new TypeError('Unexpected request chunk');
      }

      const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);

      size += bytes.length;

      if (size > maxBytes) throw new Error('Request limit exceeded');

      chunks.push(bytes);
    }

    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    signal.removeEventListener('abort', abort);
  }
};

export const readUsageRequest = async (input: Readable, signal: AbortSignal) =>
  ProviderUsageRequestSchema.parse(
    await readJsonRequest(input, signal, PROVIDER_USAGE_REQUEST_MAX_BYTES),
  );
