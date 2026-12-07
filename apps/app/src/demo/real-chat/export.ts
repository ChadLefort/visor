// oxlint-disable-next-line visor/comments
// `bun run bench:export-chat <conversation id> --db <copy> [--name name]` writes one conversation
// of a Visor store to ~/.cache/visor-bench/<name>, for `VISOR_BENCH_REAL=<name> bun run bench --only
// ios` to open on the iPhone. It reads a copy of the store (`sqlite3 state.sqlite ".backup copy"`),
// never a store a Visor has open, into memory, and starts nothing from it.
import { Database } from 'bun:sqlite';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Cursor, EntryRecord } from '@earendil-works/pi-durable';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';

import { DatabaseAccess } from '~/server/database/access';
import { createSqliteFacade } from '~/server/database/sqlite-facade';
import { durableId } from '~/server/runtime/durable-ids';
import { snapshotMessages, TRANSCRIPT_PAGE } from '~/server/runtime/snapshot/snapshot-messages';

import { realChatDirectory, writeRealChat } from './export-format';

const CHECKOUT = resolve(import.meta.dir, '../../../../..');

const USAGE = `Usage: bun run bench:export-chat <conversation id> --db <copy of state.sqlite> [--name name] [--out directory]`;

const openCopy = async (path: string) => {
  const file = new Database(path, { readonly: true });
  const bytes = file.serialize();

  file.close();
  // oxlint-disable-next-line visor/comments
  // Bytes 18 and 19 of a SQLite file say it journals with a WAL, which a database in memory can't.
  bytes.fill(1, 18, 20);

  return SqliteStorage.open(createSqliteFacade(Database.deserialize(bytes), new DatabaseAccess()));
};

const readEntries = async (storage: SqliteStorage, conversationId: ConversationId) => {
  const entries: EntryRecord[] = [];
  let cursor: Cursor | undefined;

  do {
    const page = await storage.scanEntries(
      { conversationId, order: 'ascending' },
      500,
      cursor,
      BACKGROUND_CONTEXT,
    );

    entries.push(...page.items);
    cursor = page.next;
  } while (cursor);

  return entries;
};

const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: { db: { type: 'string' }, name: { type: 'string' }, out: { type: 'string' } },
});

const conversation = Number(positionals[0]);

if (positionals.length !== 1 || !Number.isSafeInteger(conversation) || !values.db) {
  console.error(USAGE);
  process.exit(2);
}

const name = values.name ?? `chat-${conversation}`;

const directory = realChatDirectory(values.out ? resolve(values.out) : name);

if (!relative(CHECKOUT, directory).startsWith('..')) {
  console.error('A real chat stays out of the checkout. Choose a directory outside it.');
  process.exit(2);
}

const storage = await openCopy(values.db);
const entries = await readEntries(storage, durableId<ConversationId>(conversation));

if (!entries.length) {
  console.error(`The store has no entries for conversation ${conversation}.`);
  process.exit(1);
}

await writeRealChat(directory, name, entries);

const page = snapshotMessages(entries.slice(-TRANSCRIPT_PAGE).toReversed());

console.log(
  [
    `Wrote ${directory}`,
    `${entries.length} entries`,
    `The phone's first page: ${page.length} messages, ${page.filter(({ images }) => images?.length).length} with pictures, ${JSON.stringify(page).length} bytes`,
  ].join('\n'),
);
