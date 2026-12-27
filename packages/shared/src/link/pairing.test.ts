import { expect, test } from 'bun:test';

import type { PairingSide } from './link';
import { pairingMessage, pairingPollMs } from './pairing';
import cases from './pairing.fixtures.json';

const side = (state: string, toJoin?: boolean): PairingSide => ({
  ...cases.side,
  id: '0'.repeat(32),
  state: state as PairingSide['state'],
  ...(toJoin ? { toJoin } : {}),
});

test.each(cases.messages)('$name', ({ asked, toJoin, state, title, body, code }) => {
  expect(pairingMessage(side(state, toJoin), asked)).toEqual({ title, body, code });
});

test.each(cases.polls)('$name asks again in $every ms', ({ outgoing, incoming, every }) => {
  expect<number>(
    pairingPollMs({
      ...(outgoing ? { outgoing: side(outgoing) } : {}),
      incoming: incoming.map((state) => side(state)),
    }),
  ).toBe(every);
});
