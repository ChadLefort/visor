import { expect, test } from 'bun:test';

import { metaByModification } from './shared';

test('reads a transcript head again only after the file changes', async () => {
  const reads: string[] = [];

  const meta = metaByModification(async (filePath) => {
    reads.push(filePath);

    return { title: `read ${reads.length}` };
  });

  expect(await meta('/t/a.jsonl', 1)).toEqual({ title: 'read 1' });
  expect(await meta('/t/a.jsonl', 1)).toEqual({ title: 'read 1' });
  expect(await meta('/t/a.jsonl', 2)).toEqual({ title: 'read 2' });
  expect(await meta('/t/b.jsonl', 2)).toEqual({ title: 'read 3' });
  expect(reads).toEqual(['/t/a.jsonl', '/t/a.jsonl', '/t/b.jsonl']);
});
