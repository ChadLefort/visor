const HEADER_END = '\r\n\r\n';
const CONTENT_LENGTH = /content-length: *(\d+)/i;

// More than any real message. Past it a server is writing something other than this protocol, which
// would otherwise pile up here until it stopped.
const MAX_PENDING_BYTES = 64 * 1024 * 1024;

/** A message as the language server protocol carries it, counted in bytes. */
export const frame = (message: string) =>
  `Content-Length: ${Buffer.byteLength(message)}${HEADER_END}${message}`;

/**
 * Reads whole messages out of a stream that can split them anywhere, even inside a character. Throws
 * if what's waiting grows past any real message, which ends the read.
 */
export const createFrameReader = (onMessage: (message: string) => void) => {
  let pending = Buffer.alloc(0);

  return (chunk: Uint8Array) => {
    pending = Buffer.concat([pending, chunk]);

    if (pending.length > MAX_PENDING_BYTES) throw new Error('Too much from the language server.');

    for (;;) {
      const headerEnd = pending.indexOf(HEADER_END);

      if (headerEnd < 0) return;

      const length = Number(CONTENT_LENGTH.exec(pending.toString('latin1', 0, headerEnd))?.[1]);
      const start = headerEnd + HEADER_END.length;

      // A header without a length can't be followed, so what came with it goes too.
      if (!Number.isInteger(length)) {
        pending = pending.subarray(start);

        continue;
      }

      if (pending.length < start + length) return;

      onMessage(pending.toString('utf8', start, start + length));
      pending = pending.subarray(start + length);
    }
  };
};
