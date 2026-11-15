// Reads a body from outside this process without holding more of it, or waiting longer, than the
// caller allows. Web-standard, so the server and the browser extension share it.

export type BoundedBodyFailure = 'too-large' | 'timeout' | 'cancelled' | 'malformed';

const MESSAGES: Record<BoundedBodyFailure, string> = {
  'too-large': 'Body is too large.',
  timeout: 'Body took too long.',
  cancelled: 'Body was cancelled.',
  malformed: 'Body is not valid JSON.',
};

export class BoundedBodyError extends Error {
  constructor(readonly reason: BoundedBodyFailure) {
    super(MESSAGES[reason]);
  }
}

export type BoundedBodyOptions = {
  /** Bytes read before the body is refused. */
  limit: number;
  /** Milliseconds the whole body may take to arrive. */
  deadline?: number;
  /** Aborting it stops the read, like a request going away. */
  signal?: AbortSignal;
};

const concat = (chunks: Uint8Array[], size: number) => {
  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
};

/**
 * Hands each chunk of a body to `take`, in order, up to `limit` bytes in all, without keeping them.
 * One past the limit, still arriving at `deadline` or whose `signal` aborts is cancelled and refused
 * with a `BoundedBodyError`; a missing body takes nothing. Answers the bytes read.
 */
export const pumpBounded = async (
  body: ReadableStream<Uint8Array> | null | undefined,
  { limit, deadline, signal }: BoundedBodyOptions,
  take: (chunk: Uint8Array) => unknown,
): Promise<number> => {
  const reader = body?.getReader();

  if (!reader) return 0;

  const cancel = () => {
    void reader.cancel().catch(() => {
      // A stopped body may already have been cancelled or closed.
    });
  };

  let expired = false;

  const timer =
    deadline === undefined
      ? undefined
      : setTimeout(() => {
          expired = true;
          cancel();
        }, deadline);

  signal?.addEventListener('abort', cancel, { once: true });

  if (signal?.aborted) cancel();

  let size = 0;

  try {
    while (true) {
      if (signal?.aborted) throw new BoundedBodyError('cancelled');

      const { value, done } = await reader.read();

      if (signal?.aborted) throw new BoundedBodyError('cancelled');

      if (expired) throw new BoundedBodyError('timeout');

      if (done) break;

      size += value.byteLength;

      if (size > limit) {
        cancel();
        throw new BoundedBodyError('too-large');
      }

      await take(value);
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }

  return size;
};

/**
 * A body's bytes, up to `limit`. One past the limit, still arriving at `deadline` or whose `signal`
 * aborts is cancelled and refused with a `BoundedBodyError`; a missing body is empty.
 */
export const readBounded = async (
  body: ReadableStream<Uint8Array> | null | undefined,
  options: BoundedBodyOptions,
): Promise<Uint8Array<ArrayBuffer>> => {
  const chunks: Uint8Array[] = [];
  const size = await pumpBounded(body, options, (chunk) => chunks.push(chunk));

  return concat(chunks, size);
};

/** A body's JSON, read as `readBounded` reads it; an empty body or malformed JSON is refused. */
export const readBoundedJson = async (
  body: ReadableStream<Uint8Array> | null | undefined,
  options: BoundedBodyOptions,
): Promise<unknown> => {
  const bytes = await readBounded(body, options);

  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new BoundedBodyError('malformed');
  }
};
