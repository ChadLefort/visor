export class LineLimitError extends Error {}

export const readLines = async (
  stream: ReadableStream,
  limit: number,
  onLine: (line: string) => void,
) => {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = '';

  const checked = (line: string) => {
    if (line.length > limit) throw new LineLimitError(`A line ran past ${limit} characters.`);

    return line;
  };

  const deliver = (lines: string[]) => {
    for (const line of lines) if (checked(line).trim()) onLine(line);
  };

  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      const lines = (buffered + read.value).split('\n');

      buffered = checked(lines.pop() ?? '');
      deliver(lines);
    }

    deliver([buffered]);
  } finally {
    // oxlint-disable-next-line visor/comments -- cancel() rejects on a stream that already errored
    // A stream that failed has already thrown the error that matters.
    await reader.cancel().catch(() => undefined);
  }
};
