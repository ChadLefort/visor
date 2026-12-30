import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { piAdapter } from './pi';
import { metaByModification, withReadonlySqlite } from './shared';

test("reads another agent's closed database in a folder it can't write to", () => {
  const folder = mkdtempSync(join(tmpdir(), 'visor-closed-db-'));
  const file = join(folder, 'agent chats.db');
  const written = new Database(file, { create: true });

  onTestFinished(() => {
    chmodSync(folder, 0o700);
    rmSync(folder, { recursive: true });
  });

  written.run('PRAGMA journal_mode = WAL');
  written.run("CREATE TABLE chats AS SELECT 'Bake the cake' AS title");
  written.close();

  for (const suffix of ['-wal', '-shm']) rmSync(`${file}${suffix}`, { force: true });

  chmodSync(folder, 0o500);

  const read = withReadonlySqlite<unknown>(file, undefined, (database) =>
    database.query('SELECT title FROM chats').get(),
  );

  expect(read).toEqual({ title: 'Bake the cake' });
});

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

test('reads a transcript that arrives in pieces as it reads the whole one', () => {
  const said = (id: string, parentId: string | null, role: string, text: string) =>
    JSON.stringify({
      type: 'message',
      id,
      parentId,
      message: { role, content: [{ type: 'text', text }] },
    });

  const raw = [
    said('e1', null, 'user', 'Check the build'),
    said('e2', 'e1', 'assistant', 'It builds.'),
    said('e3', 'e2', 'user', 'Ship it'),
  ].join('\n');

  const reader = piAdapter.open?.();

  for (let from = 0; from < raw.length; from += 7) {
    reader?.add(raw.slice(from, from + 7));

    expect(reader?.parse(60)).toEqual(piAdapter.parse?.(raw.slice(0, from + 7), 60));
  }

  expect(reader?.parse(60).messages.map(({ id }) => id)).toEqual(['e1', 'e2:text:0', 'e3']);
});
