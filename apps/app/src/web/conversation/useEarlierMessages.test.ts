import { expect, it } from 'bun:test';

import type { Message } from '@visor/shared/types';

import { joinMessages, keepSlid } from '@/web/conversation/useEarlierMessages';

const messages = (...ids: string[]): Message[] =>
  ids.map((id) => ({ id, role: 'assistant', text: id }));

const ids = (list: Message[]) => list.map((item) => item.id);

it('keeps the messages the latest page lets go of after older pages were read', () => {
  const read = { latest: messages('c', 'd', 'e'), slid: [] };
  const next = keepSlid(keepSlid(read, messages('d', 'e', 'f')), messages('f', 'g', 'h'));
  const earlier = messages('a', 'b');

  expect(ids(next.slid)).toEqual(['c', 'd', 'e']);
  expect(ids(joinMessages([earlier, next.slid, next.latest]))).toEqual([
    'a',
    'b',
    'c',
    'd',
    'e',
    'f',
    'g',
    'h',
  ]);
});

it('joins overlapping pages once each, in order, with the newest copy of a message', () => {
  const joined = joinMessages([
    messages('a', 'b', 'c'),
    [...messages('b'), { id: 'c', role: 'assistant', text: 'newer' }, ...messages('d')],
    messages('e'),
  ]);

  expect(ids(joined)).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(joined[2]?.text).toBe('newer');
});
