import { Database } from 'bun:sqlite';

declare const self: Worker;

export type StoredImages = { entry: number; chat: number; bytes: number; at: number };

export type Measured = {
  used: number;
  spare: number;
  chats: { chat: number; bytes: number }[];
  images: StoredImages[];
};

export type MeasureAnswer = { ok: true; measured: Measured } | { ok: false; error: string };

const MEMBERS = `WITH RECURSIVE members(id, chat) AS (
  SELECT id, id FROM conversations WHERE owner_conversation_id IS NULL
  UNION ALL
  SELECT child.id, members.chat FROM members
    JOIN conversations AS child ON child.owner_conversation_id = members.id
)`;

const CHATS = `${MEMBERS}
  SELECT members.chat, sum(octet_length(entries.record)) AS bytes
  FROM members JOIN entries ON entries.conversation_id = members.id
  GROUP BY members.chat`;

const IMAGES = `${MEMBERS}
  SELECT entries.id AS entry, members.chat,
    sum(octet_length(block.value ->> '$.data')) AS bytes,
    coalesce(min(message.value ->> '$.timestamp'), 0) AS at
  FROM members
    JOIN entries ON entries.conversation_id = members.id
    JOIN json_each(entries.record, '$.model') AS message
    JOIN json_each(message.value, '$.content') AS block
  WHERE instr(entries.record, '"type":"image"') > 0
    AND block.type = 'object' AND block.value ->> '$.type' = 'image'
  GROUP BY entries.id`;

const measure = (path: string): Measured => {
  const database = new Database(path, { readonly: true, strict: true });

  const pragma = (name: string) =>
    database.query<Record<string, number>, []>(`PRAGMA ${name}`).get()?.[name] ?? 0;

  try {
    const page = pragma('page_size');
    const spare = pragma('freelist_count') * page;

    return {
      used: pragma('page_count') * page - spare,
      spare,
      chats: database.query<Measured['chats'][number], []>(CHATS).all(),
      images: database.query<StoredImages, []>(IMAGES).all(),
    };
  } finally {
    database.close(true);
  }
};

self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    self.postMessage({ ok: true, measured: measure(data) } satisfies MeasureAnswer);
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    } satisfies MeasureAnswer);
  }
};
