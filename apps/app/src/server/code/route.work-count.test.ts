import { afterEach, expect, it } from 'bun:test';

import { loadConfig } from '~/server/runtime/config.fixture';
import { openCountedApplication, seedChats } from '~/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

// oxlint-disable-next-line visor/comments
// Code's directories come from each conversation's item alone, not its runs or transcript. Every file
// read checks them again once a commit lands or two seconds pass.
it("lists Code's directories without reading any conversation's history", async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);
  await seedChats(counted, 3);

  const { result, work } = await counted.work(() => counted.request('GET', '/api/code/folders'));

  expect(result.status).toBe(200);
  expect(work.scans).toBe(0);
});
