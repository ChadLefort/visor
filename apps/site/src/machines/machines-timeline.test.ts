import { expect, test } from 'bun:test';

import { DONE_AT, pulseAt, SENT_AT, TRAVEL } from './machines-timeline';

test('the pulse goes out with the message and comes back with the report', () => {
  expect(pulseAt(SENT_AT - 0.1)).toBeUndefined();
  expect(pulseAt(SENT_AT + TRAVEL / 2)).toBeCloseTo(0.5);
  expect(pulseAt(SENT_AT + TRAVEL + 0.1)).toBeUndefined();
  expect(pulseAt(DONE_AT + TRAVEL / 4)).toBeCloseTo(0.75);
});
