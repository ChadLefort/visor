import { expect, it } from 'bun:test';

import { splitStreaming } from './streaming-markdown';

it('splits a streaming reply at its last blank line', () => {
  expect(splitStreaming('First paragraph.\n\nSecond.\n\nStill typ')).toEqual({
    head: 'First paragraph.\n\nSecond.\n\n',
    tail: 'Still typ',
  });
});

it('keeps the whole reply in the tail without a blank line', () => {
  expect(splitStreaming('One line\nand another')).toEqual({
    head: '',
    tail: 'One line\nand another',
  });
  expect(splitStreaming('')).toEqual({ head: '', tail: '' });
});

it('settles a blank line only once the next line shows where it starts', () => {
  expect(splitStreaming('Done.\n\n')).toEqual({ head: '', tail: 'Done.\n\n' });
  expect(splitStreaming('Done.\n\nN')).toEqual({ head: 'Done.\n\n', tail: 'N' });
});

it('keeps indented list content with the list above it', () => {
  const continued = '- item\n\n    more of the item\n\n- next';

  expect(splitStreaming(continued)).toEqual({
    head: '- item\n\n    more of the item\n\n',
    tail: '- next',
  });
});

it('treats an indented fence as a fence', () => {
  const nested = '- item\n\n    ```js\n    a\n\n    b\n    ```\n\nAfter';

  expect(splitStreaming(nested)).toEqual({
    head: '- item\n\n    ```js\n    a\n\n    b\n    ```\n\n',
    tail: 'After',
  });
  expect(splitStreaming('- item\n\n    ```js\n    a\n\nb')).toEqual({
    head: '',
    tail: '- item\n\n    ```js\n    a\n\nb',
  });
});

it('waits for a blank line to finish arriving', () => {
  expect(splitStreaming('Done.\n')).toEqual({ head: '', tail: 'Done.\n' });
  expect(splitStreaming('Done.\n  ')).toEqual({ head: '', tail: 'Done.\n  ' });
});

it('never splits inside an open code fence', () => {
  const open = 'Intro.\n\n```ts\nconst a = 1;\n\nconst b = 2;';

  expect(splitStreaming(open)).toEqual({
    head: 'Intro.\n\n',
    tail: '```ts\nconst a = 1;\n\nconst b = 2;',
  });
});

it('splits after a closed code fence', () => {
  const closed = '```\na\n\nb\n```\n\nAfter';

  expect(splitStreaming(closed)).toEqual({ head: '```\na\n\nb\n```\n\n', tail: 'After' });
});

it('only closes a fence on a matching marker at least as long', () => {
  const tildes = '~~~\n```\n\n~~~~\n\nAfter';
  const longer = '````\n```\n\nstill code';

  expect(splitStreaming(tildes)).toEqual({ head: '~~~\n```\n\n~~~~\n\n', tail: 'After' });
  expect(splitStreaming(longer)).toEqual({ head: '', tail: longer });
});

it('keeps a sample fence indented four spaces inside the block it sits in', () => {
  const sample = '```md\n    ```\n\nstill code';
  const closed = sample + '\n```\n\nAfter';

  expect(splitStreaming(sample)).toEqual({ head: '', tail: sample });
  expect(splitStreaming(closed)).toEqual({ head: sample + '\n```\n\n', tail: 'After' });
});
