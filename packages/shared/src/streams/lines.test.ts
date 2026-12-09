import { expect, it } from 'bun:test';

import { LineLimitError, readLines } from './lines';

const streamOf = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));

      controller.close();
    },
  });

it('hands over lines split across chunks, skips blank ones and keeps the last without a newline', async () => {
  const lines: string[] = [];

  await readLines(streamOf('{"a":', '1}\n\n{"b"', ':2}\n{"c":3}'), 20, (line) => lines.push(line));

  expect(lines).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
});

it('refuses a line longer than the limit, finished or not', async () => {
  await expect(readLines(streamOf('short\n', 'x'.repeat(11)), 10, () => {})).rejects.toThrow(
    LineLimitError,
  );
  await expect(readLines(streamOf(`${'x'.repeat(11)}\nok\n`), 10, () => {})).rejects.toThrow(
    LineLimitError,
  );
});
