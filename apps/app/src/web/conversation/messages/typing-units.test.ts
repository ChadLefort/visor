import { expect, it, spyOn } from 'bun:test';

import { typingUnits } from './typing-units';
import type { Progress } from './typing-units';
import fixtures from './typing.fixtures.json';

const typed = (text: string, progress: Progress = 'streaming') => {
  let start = 0;

  return typingUnits(text, progress).units.map(({ from, end }) => {
    const unit =
      from === end
        ? text.slice(start, end)
        : `${text.slice(start, from - 1)}|${text.slice(from - 1, end)}`;

    start = end;

    return unit;
  });
};

it('waits while a line is inside inline syntax, and types on once it closes', () => {
  expect(typed('a `code and more ')).toEqual(['|a ']);
  expect(typed('An *emphasis and more ')).toEqual(['|An ']);
  expect(typed('An *emphasis* and 5 * 3 now ')).toEqual([
    '|An ',
    '*emphasis* ',
    '|and ',
    '|5 ',
    '* |3 ',
    '|now ',
  ]);
  expect(typed('A snake_case name ')).toEqual(['|A ', 'snake_case ', '|name ']);
  expect(typed('A ~~gone word ')).toEqual(['|A ']);
  expect(typed('See [link](http://a and more ')).toEqual(['|See ']);
  expect(typed('See [link](http://a) and [1] now ')).toEqual([
    '|See ',
    '[link](http://a) ',
    '|and ',
    '[1] ',
    '|now ',
  ]);
});

it.each(fixtures.units)('splits as the phone does: $name', ({ text, progress, units }) => {
  const typed = typingUnits(text, progress as Progress);

  expect(typed.units.map(({ from, end }) => [from, end])).toEqual(units);
});

it.each([1, 3, 7, 19])(
  'reads on as a reply grows %i at a time, as a scan from its start',
  (step) => {
    const text = [...fixtures.growing, ...fixtures.growing.toReversed()].join('\n');
    let typed = typingUnits('', 'streaming');

    for (let length = step; length < text.length; length += step) {
      const grown = text.slice(0, length);

      typed = typingUnits(grown, 'streaming', typed);
      expect(typed.units).toEqual(typingUnits(grown, 'streaming').units);

      for (const progress of ['rested', 'ended'] as const) {
        const resting = typingUnits(grown, progress, typed);

        expect(resting.units).toEqual(typingUnits(grown, progress).units);
        expect(typingUnits(text, 'streaming', resting).units).toEqual(
          typingUnits(text, 'streaming').units,
        );
      }
    }
  },
);

it('reads no word of a growing paragraph twice', () => {
  const read = 'the cube says so '.repeat(200);
  const typed = typingUnits(`${read}and`, 'streaming');
  const matched = spyOn(RegExp.prototype, 'test');

  try {
    typingUnits(`${read}and more words`, 'streaming', typed);

    const words = matched.mock.calls.filter(([text]) => /^\S+$/.test(text)).map(([text]) => text);

    expect([...new Set(words)]).toEqual(['and', 'more', 'words']);
  } finally {
    matched.mockRestore();
  }
});
