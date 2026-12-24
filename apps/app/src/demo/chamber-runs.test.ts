import { expect, it } from 'bun:test';

import { CHAMBER_SPLIT, chamberRunReply } from './chamber-runs';

it('lets go of a held run once it is stopped', async () => {
  const briefs = JSON.stringify(CHAMBER_SPLIT.calls);
  const stop = new AbortController();
  const held = chamberRunReply(briefs, 'implement', 99, stop.signal);

  expect(await Promise.race([held, Bun.sleep(20)])).toBeUndefined();

  stop.abort();

  expect((await held)?.content).toEqual([{ type: 'text', text: 'Still on it.' }]);
});
