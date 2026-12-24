import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import { SnapshotPatchSchema, StreamSnapshotSchema } from '@visor/shared/streams/snapshot-patch';
import * as z from 'zod/mini';

import { captured, CAPTURES, FIXTURES } from './ios-fixture-captures';

// oxlint-disable-next-line visor/comments -- streams have no captured fixtures
// The streams aren't captured, so only these schemas keep them to what the server sends.
const STREAMS: Record<string, Record<string, z.ZodMiniType>> = {
  'conversation.sse': {
    snapshot: z.object({
      revision: StreamSnapshotSchema.shape.revision,
      value: ConversationSnapshotSchema,
    }),
    patch: SnapshotPatchSchema,
  },
  'needs.sse': { [NEEDS_EVENT]: NeedsSchema },
};

// Capturing needs a demo running, so this checks what's committed still matches the server's schemas.
test.each(Object.entries(CAPTURES))('%s is what the server sends', async (name, { schema }) => {
  expect(z.safeParse(schema, await Bun.file(join(FIXTURES, name)).json()).error).toBeUndefined();
});

test("a captured reply names the demo's home, not the temp folder it ran from", async () => {
  const home = '/private/var/folders/ab/cd/T/visor-demo-3gBkxk/home';
  const reply = { folder: `${home}/.config/visor/memory`, error: `spawn '${home}/.local/bin/mcp'` };

  await using server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => Response.json(reply),
  });

  expect(await captured(server.url.origin, { path: '/api/memory', schema: z.unknown() })).toEqual({
    folder: '/home/chell/.config/visor/memory',
    error: "spawn '/home/chell/.local/bin/mcp'",
  });
});

test.each(Object.entries(STREAMS))('%s streams what the server sends', async (name, schemas) => {
  const events = (await Bun.file(join(FIXTURES, name)).text())
    .split('\n\n')
    .filter((block) => block.trim())
    .map((block) => ({
      event: block.match(/^event: (.*)$/m)?.[1] ?? '',
      data: block.match(/^data: (.*)$/m)?.[1] ?? '',
    }));

  expect(events.length).toBeGreaterThan(0);

  for (const { event, data } of events) {
    const schema = schemas[event];

    expect(
      schema ? z.safeParse(schema, JSON.parse(data)).error : `no schema for ${event}`,
    ).toBeUndefined();
  }
});

test('every fixture has a schema to keep to', async () => {
  const files = (await readdir(FIXTURES)).filter(
    (name) => name.endsWith('.json') || name.endsWith('.sse'),
  );

  expect(files.toSorted()).toEqual([...Object.keys(CAPTURES), ...Object.keys(STREAMS)].toSorted());
});
