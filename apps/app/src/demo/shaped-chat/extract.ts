// oxlint-disable-next-line visor/comments -- how the bench:chat-shape command is run
// `bun run bench:chat-shape <name or directory> --out <file>` measures a chat bun run
// bench:export-chat wrote and writes its shape: numbers and kind names, none of the chat's words,
// names or pictures, so the shape can be committed and the demo can tell a made-up chat like it.
import { parseArgs } from 'node:util';

import type { EntryDraft } from '@earendil-works/pi-durable';

import { readRealChat, realChatDirectory } from '../real-chat/export-format';
import { chatShape } from './shape';

const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: { out: { type: 'string' } },
});

const [chat] = positionals;

if (positionals.length !== 1 || !chat || !values.out) {
  console.error('Usage: bun run bench:chat-shape <name or directory> --out <file>');
  process.exit(2);
}

const { entries } = await readRealChat(realChatDirectory(chat));
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The schema checks an entry's shape, and pi-durable has none for the messages it stored itself.
const shape = chatShape(entries as EntryDraft[]);

await Bun.write(
  values.out,
  `{"entries":[\n${shape.entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]}\n`,
);

console.log(`Wrote ${values.out}: ${shape.entries.length} entries`);
