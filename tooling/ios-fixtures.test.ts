import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import * as z from 'zod/mini';

import { CAPTURES, FIXTURES, STREAMS } from './ios-fixtures';

// Capturing needs a demo running, so this checks what's committed still matches the server's schemas.
test.each(Object.entries(CAPTURES))('%s is what the server sends', async (name, { schema }) => {
  expect(z.safeParse(schema, await Bun.file(join(FIXTURES, name)).json()).error).toBeUndefined();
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
