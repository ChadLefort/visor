import { expect, test } from 'bun:test';

import { PeerRefusedError } from '~/server/link/peer-call';
import type { PeerRefusedKind } from '~/server/link/peer-call';

import { lookRemote } from './remote-runs';

const MAC = { url: 'https://mac.example.test', name: 'Mac' };

const lookRefused = (kind: PeerRefusedKind) => {
  const refuse = () => Promise.reject(new PeerRefusedError(kind, 'Not now.'));

  return lookRemote(
    {
      other: () => MAC,
      named: () => MAC,
      ask: refuse,
      exec: refuse,
      repository: refuse,
      identity: async () => undefined,
    },
    { orchestrator: 'PROJ-1', run: 'run-1', title: 'API part', instance: MAC.url },
  );
};

test("a run fails once its instance says no, but not while it doesn't recognize this one", async () => {
  expect(await lookRefused('refused')).toMatchObject({
    state: 'failed',
    note: 'Mac turned it away: Not now.',
  });
  expect(await lookRefused('unrecognized')).toMatchObject({
    state: 'working',
    note: "Mac doesn't recognize this instance. Check that both computers' clocks are right and that they're still linked.",
  });
});
