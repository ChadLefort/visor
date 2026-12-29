const FIRST_BYTES_MS = 10_000;

const NOTHING_PIPED = `Nothing was piped in after ${FIRST_BYTES_MS / 1000} seconds, so your message goes without it. Add < /dev/null to skip this wait.\n`;

const restOf = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  first: Uint8Array | undefined,
) => {
  const decoder = new TextDecoder();
  let text = '';
  let chunk = first;

  while (chunk) {
    text += decoder.decode(chunk, { stream: true });
    chunk = (await reader.read()).value;
  }

  return text + decoder.decode();
};

// oxlint-disable-next-line visor/comments -- ssh and Node's exec leave a command's stdin open and empty
// Beside a message, stdin can be a pipe nobody writes to, so only its first bytes have a time limit.
export const pipedText = async (
  words: readonly string[],
  stream: ReadableStream<Uint8Array> = Bun.stdin.stream(),
) => {
  const reader = stream.getReader();
  const waited = Promise.withResolvers<undefined>();

  const timer = words.some((word) => word.trim())
    ? setTimeout(waited.resolve, FIRST_BYTES_MS)
    : undefined;

  const first = await Promise.race([reader.read(), waited.promise]);

  clearTimeout(timer);

  if (first) return restOf(reader, first.value);

  process.stderr.write(NOTHING_PIPED);
  reader.cancel().catch(() => {});

  return '';
};
