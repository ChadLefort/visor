import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { assertSafeTranscriptFile, readBoundedTail } from './safe-fs';

test('rejects symlinks and outside paths and aligns bounded tail to line boundary', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-safe-fs-'));

  try {
    const root = join(dir, 'root');
    const outside = join(dir, 'outside.jsonl');

    await mkdir(root, { recursive: true });
    await writeFile(outside, '{"a":1}\n');

    const link = join(root, 'link.jsonl');

    await symlink(outside, link);

    await expect(assertSafeTranscriptFile(root, link)).rejects.toThrow();
    await expect(assertSafeTranscriptFile(root, outside)).rejects.toThrow();

    const big = join(root, 'big.jsonl');

    await writeFile(big, '{"line":1}\n{"line":2}\n{"line":3}\n');

    const tail = await readBoundedTail(big, 22);

    expect(tail.truncated).toBe(true);
    expect(tail.text).toBe('{"line":3}\n');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
