import * as z from 'zod/mini';

const ESC = 0x1b;
const APC = 0x5f;
const BACKSLASH = 0x5c;

// oxlint-disable-next-line visor/comments
// Rex keeps at most 64 MiB of scrollback, so a larger snapshot is sent as it stands, and a message
// that never ends is a program's bytes, not Rex's.
const MAX_SNAPSHOT_BYTES = 80 * 1024 * 1024;
const MAX_MESSAGE_BYTES = 64 * 1024;

const MessageSchema = z.union([
  z.object({ type: z.literal('resize'), cols: z.int(), rows: z.int() }),
  z.object({ type: z.literal('child_exited'), exit_code: z.optional(z.nullable(z.int())) }),
]);

export type RexPart =
  | { type: 'snapshot'; bytes: Uint8Array }
  | { type: 'data'; bytes: Uint8Array }
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'exit'; code: number | undefined };

const indexOf = (bytes: Uint8Array, needle: Uint8Array, from = 0) => {
  for (
    let at = bytes.indexOf(needle[0] ?? 0, from);
    at !== -1;
    at = bytes.indexOf(needle[0] ?? 0, at + 1)
  ) {
    if (needle.every((byte, offset) => bytes[at + offset] === byte)) return at;
  }

  return -1;
};

// How much of the end of bytes could be the start of the marker, which the next chunk may finish.
const partialTail = (bytes: Uint8Array, marker: Uint8Array) => {
  for (let length = Math.min(marker.length - 1, bytes.length); length > 0; length--) {
    if (
      marker
        .subarray(0, length)
        .every((byte, offset) => bytes[bytes.length - length + offset] === byte)
    ) {
      return length;
    }
  }

  return 0;
};

const terminator = (bytes: Uint8Array, from: number) => {
  for (let at = bytes.indexOf(ESC, from); at !== -1; at = bytes.indexOf(ESC, at + 1)) {
    if (bytes[at + 1] === BACKSLASH) return at;
  }

  return -1;
};

const parsed = (json: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(json));
  } catch {
    return undefined;
  }
};

// A message this version doesn't know, like `theme`, still ends the snapshot.
const message = (json: Uint8Array): RexPart | undefined => {
  const read = MessageSchema.safeParse(parsed(json));

  if (!read.success) return undefined;

  return read.data.type === 'resize'
    ? { type: 'resize', cols: read.data.cols, rows: read.data.rows }
    : { type: 'exit', code: read.data.exit_code ?? undefined };
};

/**
 * Splits a Rex terminal stream into its snapshot, the program's bytes and Rex's own messages. Rex
 * marks its messages `ESC _ rex1;<nonce>;<json> ESC \\` with the welcome's nonce, so one a program
 * printed stays in the program's bytes. Everything before the first message is the snapshot.
 */
export const rexStreamParser = (nonce: bigint) => {
  const marker = Uint8Array.from([ESC, APC, ...new TextEncoder().encode(`rex1;${nonce};`)]);
  let held = new Uint8Array();
  let snapshot: Uint8Array[] | undefined = [];
  let snapshotBytes = 0;

  const read = (parts: RexPart[], part: RexPart | undefined) => {
    if (snapshot) parts.push({ type: 'snapshot', bytes: Buffer.concat(snapshot) });

    snapshot = undefined;

    if (part) parts.push(part);
  };

  const output = (bytes: Uint8Array, parts: RexPart[]) => {
    if (!bytes.length) return;

    if (!snapshot) return void parts.push({ type: 'data', bytes });

    snapshot.push(bytes);
    snapshotBytes += bytes.length;

    if (snapshotBytes > MAX_SNAPSHOT_BYTES) read(parts, undefined);
  };

  return (chunk: Uint8Array) => {
    const bytes = held.length ? Buffer.concat([held, chunk]) : chunk;
    const parts: RexPart[] = [];
    let at = 0;

    for (let start = indexOf(bytes, marker); start !== -1; start = indexOf(bytes, marker, at)) {
      const end = terminator(bytes, start + marker.length);

      if (end === -1) break;

      output(bytes.subarray(at, start), parts);
      read(parts, message(bytes.subarray(start + marker.length, end)));
      at = end + 2;
    }

    const open = indexOf(bytes, marker, at);

    const keep =
      open === -1
        ? partialTail(bytes.subarray(at), marker)
        : bytes.length - open > MAX_MESSAGE_BYTES
          ? 0
          : bytes.length - open;

    output(bytes.subarray(at, bytes.length - keep), parts);
    held = Uint8Array.from(bytes.subarray(bytes.length - keep));

    return parts;
  };
};
