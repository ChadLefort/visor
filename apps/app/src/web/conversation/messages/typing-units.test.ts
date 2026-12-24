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

it('types each word with the space after it, and waits for the last until it is whole', () => {
  expect(typed('The cake is a li')).toEqual(['|The ', '|cake ', '|is ', '|a ']);
  expect(typed('The cake is a lie', 'ended')).toEqual(['|The ', '|cake ', '|is ', '|a ', '|lie']);
  expect(typed('One\nTwo ')).toEqual(['|One\n', '|Two ']);
});

it('shows a list marker, heading marks or a rule with the word after them', () => {
  expect(typed('Steps:\n\n- Open it\n1. Find')).toEqual(['|Steps:\n', '\n- |Open ', '|it\n']);
  expect(typed('## Title\n\n---\n\nNext ')).toEqual(['## |Title\n', '\n---\n\n|Next ']);
});

it('shows a word with Markdown in it whole, once its syntax has closed', () => {
  expect(typed('Take the **cake to')).toEqual(['|Take ', '|the ']);
  expect(typed('Take the **cake** to `chamber 19` now ')).toEqual([
    '|Take ',
    '|the ',
    '**cake** ',
    '|to ',
    '`chamber 19` ',
    '|now ',
  ]);
  expect(typed('See [the docs](https://example.com/a) now ')).toEqual([
    '|See ',
    '[the docs](https://example.com/a) ',
    '|now ',
  ]);
  expect(typed('Tom &amp; Jerry ')).toEqual(['|Tom ', '&amp; ', '|Jerry ']);
});

it('types a code block a line at a time, its fence showing with the first line', () => {
  const code = 'Run:\n\n```ts\nconst cake = 1;\n\n  lie();\n```\n\nDone ';

  expect(typed(code)).toEqual([
    '|Run:\n',
    '\n```ts\n|const cake = 1;\n',
    '\n',
    '  |lie();\n',
    '```\n\n|Done ',
  ]);
  expect(typed('```ts\nconst cake')).toEqual([]);
});

it("shows a table's header only with its divider, then types its cells", () => {
  expect(typed('| Cake | Lie |\n| --- | ---')).toEqual([]);
  expect(typed('| Cake | Lie |\n| --- | --- |\n| yes | no |\n')).toEqual([
    '| Cake | Lie |\n| --- | --- |\n',
    '| |yes ',
    '| |no ',
  ]);
  expect(typed('| not a table\nJust text ')).toEqual(['| not a table\n', '|Just ', '|text ']);
});

it('types a last plain word once the reply rests, and whatever is left once it ends', () => {
  expect(typed('The cake is a li', 'rested')).toEqual(['|The ', '|cake ', '|is ', '|a ', '|li']);
  expect(typed('Run `bun ru', 'rested')).toEqual(['|Run ']);
  expect(typed('Tom &am', 'rested')).toEqual(['|Tom ']);
  expect(typed('Unclosed **bold', 'ended')).toEqual(['|Unclosed ', '**bold']);
  expect(typed('Done.\n\n', 'ended')).toEqual(['|Done.\n', '\n']);
});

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

// The phone's port reads the same cases, so the two split a reply alike.
it.each(fixtures.units)('splits as the phone does: $name', ({ text, progress, units }) => {
  const typed = typingUnits(text, progress as Progress);

  expect(typed.units.map(({ from, end }) => [from, end])).toEqual(units);
});

const GROWING = [
  'The cube is **not a lie**, it says so in `chamber 09` and [the notes](https://a.b/c d), 5 * 3 _yes_ no. ',
  '- One **item** here\n- Two `half code\n1. Three\n   more of it\n',
  '| Cake | Lie |\n| --- | --- |\n| yes | `no` |\n\n| not a table\nJust text\n',
  'Run:\r\n\r\n```ts\r\nconst a = 1;\r\n\r\n  b();\r\n```\r\nDone\r\n',
  '~~~~\n~~~\nstill code\n~~~~\nout of it\n``````\n```\n``````\n',
  '🎂 é שלום עולם 👩‍🚀 &amp; ~~gone~~ \\*kept\\* [half](http://x\n',
  '\n\n---\n\n## Title #\n> quoted **text\n>\n',
];

it.each([1, 3, 7, 19])(
  'reads on as a reply grows %i at a time, as a scan from its start',
  (step) => {
    const text = [...GROWING, ...GROWING.toReversed()].join('\n');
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
