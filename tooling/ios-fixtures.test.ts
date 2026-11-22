import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import * as z from 'zod/mini';

import { CAPTURES, FIXTURES } from './ios-fixtures';

// Capturing needs a demo running, so this checks what's committed still matches the server's schemas.
test.each(Object.entries(CAPTURES))('%s is what the server sends', async (name, { schema }) => {
  expect(z.safeParse(schema, await Bun.file(join(FIXTURES, name)).json()).error).toBeUndefined();
});

test('every captured JSON response has a schema to keep to', async () => {
  const files = (await readdir(FIXTURES)).filter((name) => name.endsWith('.json'));

  expect(files.toSorted()).toEqual(Object.keys(CAPTURES).toSorted());
});
