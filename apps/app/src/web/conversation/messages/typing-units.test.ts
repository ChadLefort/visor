import { expect, it } from 'bun:test';

import { opensInline, type Progress, typingUnits } from './typing-units';
import fixtures from './typing.fixtures.json';

// Each unit as the text it adds, with `|` where its letters start typing; a unit with none shows whole.
const typed = (text: string, progress: Progress = 'streaming') => {
  let start = 0;

  return typingUnits(text, progress).map(({ from, end }) => {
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
  // A line still arriving waits, even one that would close the fence.
  expect(typed('```ts\nconst cake')).toEqual([]);
});

it("shows a table's header only with its divider, then types its cells", () => {
  expect(typed('| Cake | Lie |\n| --- | ---')).toEqual([]);
  expect(typed('| Cake | Lie |\n| --- | --- |\n| yes | no |\n')).toEqual([
    '| Cake | Lie |\n| --- | --- |\n',
    '| |yes ',
    '| |no ',
  ]);
  // Pipes without a divider are a line of text.
  expect(typed('| not a table\nJust text ')).toEqual(['| not a table\n', '|Just ', '|text ']);
});

it('types a last plain word once the reply rests, and whatever is left once it ends', () => {
  expect(typed('The cake is a li', 'rested')).toEqual(['|The ', '|cake ', '|is ', '|a ', '|li']);
  expect(typed('Run `bun ru', 'rested')).toEqual(['|Run ']);
  expect(typed('Tom &am', 'rested')).toEqual(['|Tom ']);
  expect(typed('Unclosed **bold', 'ended')).toEqual(['|Unclosed ', '**bold']);
  expect(typed('Done.\n\n', 'ended')).toEqual(['|Done.\n', '\n']);
});

it('knows when a line ends inside inline syntax', () => {
  expect(opensInline('a `code')).toBe(true);
  expect(opensInline('a `code` b')).toBe(false);
  expect(opensInline('an *emphasis')).toBe(true);
  expect(opensInline('an *emphasis* and 5 * 3')).toBe(false);
  expect(opensInline('snake_case')).toBe(false);
  expect(opensInline('[link](http://a')).toBe(true);
  expect(opensInline('[link](http://a) and [1]')).toBe(false);
  expect(opensInline('~~gone')).toBe(true);
});

// The phone's port reads the same cases, so the two split a reply alike.
it.each(fixtures.units)('splits as the phone does: $name', ({ text, progress, units }) => {
  expect(typingUnits(text, progress as Progress).map(({ from, end }) => [from, end])).toEqual(
    units,
  );
});
