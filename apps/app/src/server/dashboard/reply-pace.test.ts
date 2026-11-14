import { expect, it } from 'bun:test';

import { followReplyPace, type ReplyPace } from './reply-pace';

const follow = () => {
  let now = 0;
  const reports: ReplyPace[] = [];

  const pace = followReplyPace(
    () => now,
    (report) => reports.push(report),
  );

  return { pace, reports, at: (ms: number) => (now = ms) };
};

it('reports each reply once it ends: how its text grew and how many snapshots carried it', () => {
  const { pace, reports, at } = follow();

  at(100);
  pace.live(40);
  pace.read(40);
  at(180);
  pace.live(90);
  at(260);
  pace.live(400);
  pace.read(400);
  // A read with nothing new isn't sent.
  pace.read(400);
  at(900);
  pace.live(0);
  pace.read(0);

  expect(reports).toEqual([
    { grew: 3, spanMs: 160, chars: 400, largestStepChars: 310, snapshots: 2 },
  ]);
});

it('starts another reply when the text starts again shorter, and reports one cut off by close', () => {
  const { pace, reports, at } = follow();

  pace.live(100);
  pace.read(100);
  at(50);
  pace.live(20);
  pace.read(20);
  pace.end();
  pace.end();

  expect(reports).toEqual([
    { grew: 1, spanMs: 0, chars: 100, largestStepChars: 100, snapshots: 1 },
    { grew: 1, spanMs: 0, chars: 20, largestStepChars: 20, snapshots: 1 },
  ]);
});

it('reports nothing for a stream that never saw a reply', () => {
  const { pace, reports } = follow();

  pace.read(0);
  pace.live(0);
  pace.end();

  expect(reports).toEqual([]);
});
