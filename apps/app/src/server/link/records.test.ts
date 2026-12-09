import { expect, test } from 'bun:test';

import {
  answerOffer,
  clampStamps,
  isNewerRecord,
  RECORD_BATCH,
  RECORDS_BODY_BYTES,
  recordStamp,
} from './records';

const todo = (at: number, title: string) => ({ id: 'todo-a', at, value: { id: 'todo-a', title } });

test('the newest edit wins, whichever side it comes from', () => {
  expect(isNewerRecord(todo(2, 'Later'), todo(1, 'Earlier'))).toBe(true);
  expect(isNewerRecord(todo(1, 'Earlier'), todo(2, 'Later'))).toBe(false);
  expect(isNewerRecord(todo(1, 'New'), undefined)).toBe(true);
});

test('the same record is never newer than itself, whatever order its fields are in', () => {
  const reordered = { id: 'todo-a', at: 1, value: { title: 'Same', id: 'todo-a' } };

  expect(recordStamp(reordered)).toBe(recordStamp(todo(1, 'Same')));
  expect(isNewerRecord(reordered, todo(1, 'Same'))).toBe(false);
});

test('two different edits made at the same moment settle the same way on every instance', () => {
  const a = todo(5, 'From MacBook');
  const b = todo(5, 'From iMac');

  expect(isNewerRecord(a, b)).not.toBe(isNewerRecord(b, a));
});

test('a tombstone beats an older edit, and a later edit beats it', () => {
  const buried = { id: 'todo-a', at: 3, deleted: true as const };

  expect(isNewerRecord(buried, todo(2, 'Stale copy'))).toBe(true);
  expect(isNewerRecord(todo(2, 'Stale copy'), buried)).toBe(false);
  expect(isNewerRecord(todo(4, 'Made again'), buried)).toBe(true);
});

test('an offer is answered with what the other side lacks and asks for what it has newer', () => {
  const mine = [
    todo(2, 'Mine is newer'),
    { id: 'todo-b', at: 1, value: { id: 'todo-b' } },
    { id: 'todo-c', at: 1, value: { id: 'todo-c' } },
    { id: 'todo-d', at: 9, deleted: true as const },
  ];

  const answer = answerOffer(mine, {
    'todo-a': recordStamp(todo(1, 'Theirs is older')),
    'todo-b': recordStamp({ id: 'todo-b', at: 3, value: { id: 'todo-b', title: 'Edited' } }),
    'todo-c': recordStamp({ id: 'todo-c', at: 1, value: { id: 'todo-c' } }),
    'todo-e': recordStamp({ id: 'todo-e', at: 1, value: { id: 'todo-e' } }),
  });

  expect(answer.records.map((record) => record.id)).toEqual(['todo-a', 'todo-d']);
  expect(answer.want).toEqual(['todo-b', 'todo-e']);
});

test('a large first sync goes in batches', () => {
  const mine = Array.from({ length: RECORD_BATCH + 5 }, (_, index) => ({
    id: `todo-${index}`,
    at: 1,
    value: { index },
  }));

  expect(answerOffer(mine, {}).records).toHaveLength(RECORD_BATCH);
});

test('a batch fits in what the other side accepts, but always carries one record however large', () => {
  const large = (index: number, bytes: number) => ({
    id: `todo-${index}`,
    at: 1,
    value: { title: 'x'.repeat(bytes) },
  });

  const answer = answerOffer(
    Array.from({ length: 5 }, (_, index) => large(index, RECORDS_BODY_BYTES / 3)),
    {},
  );

  expect(answer.records.length).toBeGreaterThan(0);
  expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThan(RECORDS_BODY_BYTES);
  expect(answerOffer([large(0, RECORDS_BODY_BYTES / 2)], {}).records).toHaveLength(1);
});

test('a version either side refused is neither sent nor asked for again, but a newer one is', () => {
  const refusedHere = todo(5, 'Unreadable here');
  const refusedThere = { ...todo(2, 'Unreadable there'), id: 'todo-b' };

  const answer = answerOffer(
    [refusedThere, { id: 'todo-c', at: 1, value: { id: 'todo-c' } }],
    { 'todo-a': recordStamp(refusedHere) },
    {
      mine: new Map([['todo-a', recordStamp(refusedHere)]]),
      theirs: { 'todo-b': recordStamp(refusedThere) },
    },
  );

  expect(answer).toEqual({ records: [{ id: 'todo-c', at: 1, value: { id: 'todo-c' } }], want: [] });
  expect(
    answerOffer(
      [],
      { 'todo-a': recordStamp(todo(6, 'Fixed')) },
      {
        mine: new Map([['todo-a', recordStamp(refusedHere)]]),
      },
    ).want,
  ).toEqual(['todo-a']);
});

test("another instance's stamp counts for no later than five minutes past this clock", () => {
  const now = Date.parse('2026-11-20T15:00:00.000Z');
  const ahead = { ...todo(8.64e15, 'Pinned'), deleted: undefined };

  expect(clampStamps([todo(now - 1, 'Past'), todo(now + 60_000, 'Soon'), ahead], now)).toEqual([
    todo(now - 1, 'Past'),
    todo(now + 60_000, 'Soon'),
    { ...ahead, at: now + 5 * 60_000 },
  ]);
});
