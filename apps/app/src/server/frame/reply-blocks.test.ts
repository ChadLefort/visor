import { expect, test } from 'bun:test';

import { FrameChatSchema } from '@visor/frame-shared/wire/frame';
import type { ReplyBlock, ReplyInline } from '@visor/frame-shared/wire/reply';
import * as z from 'zod/mini';

import { drawnChat } from './reply-blocks';

const text = (words: string): ReplyInline => ({ kind: 'text', text: words });

const paragraph = (...children: ReplyInline[]): ReplyBlock => ({ kind: 'paragraph', children });

const shown = (source: string) => {
  const chat = drawnChat({
    title: 'Porch',
    running: false,
    messages: [{ id: 'm1', from: 'visor', text: source }],
  });

  expect(z.parse(FrameChatSchema, chat)).toEqual(chat);

  return chat.messages[0]?.blocks ?? [];
};

test('a reply keeps its shape: styled words, lists in lists, code, quotes and tables', () => {
  expect(
    shown(
      '## Porch\n\n**On** at *dusk*, ~~not~~ `23:00`\n\n3. one\n4. two\n   - under\n\n```yaml\na: 1\n```\n\n> so\n\n---\n\n| Room | Level |\n|:--|--:|\n| Hall | 80% |',
    ),
  ).toEqual([
    { kind: 'heading', level: 2, children: [text('Porch')] },
    paragraph(
      { kind: 'strong', children: [text('On')] },
      text(' at '),
      { kind: 'em', children: [text('dusk')] },
      text(', '),
      { kind: 'strike', children: [text('not')] },
      text(' '),
      { kind: 'code', text: '23:00' },
    ),
    {
      kind: 'list',
      ordered: true,
      start: 3,
      items: [
        [paragraph(text('one'))],
        [
          paragraph(text('two')),
          { kind: 'list', ordered: false, start: 1, items: [[paragraph(text('under'))]] },
        ],
      ],
    },
    { kind: 'code', text: 'a: 1' },
    { kind: 'quote', blocks: [paragraph(text('so'))] },
    { kind: 'rule' },
    {
      kind: 'table',
      head: [
        { align: 'left', children: [text('Room')] },
        { align: 'right', children: [text('Level')] },
      ],
      rows: [
        [
          { align: 'left', children: [text('Hall')] },
          { align: 'right', children: [text('80%')] },
        ],
      ],
    },
  ]);
});

test('every new line is a line break, Windows ones too', () => {
  expect(shown('one\ntwo\r\nthree')).toEqual([
    paragraph(text('one'), { kind: 'break' }, text('two'), { kind: 'break' }, text('three')),
  ]);
});

test.each(['<script>alert("x")</script> & <b>', 'Total\n=====', '[docs]: /porch'])(
  '%j stays the words it is',
  (source) => {
    expect(
      shown(source).flatMap((block) => (block.kind === 'paragraph' ? block.children : [])),
    ).toEqual(
      source
        .split('\n')
        .flatMap((line, at) => [...(at ? [{ kind: 'break' as const }] : []), text(line)]),
    );
  },
);

test('a task keeps its box as words', () => {
  expect(shown('- [ ] water the ferns')).toEqual([
    {
      kind: 'list',
      ordered: false,
      start: 1,
      items: [[paragraph(text('[ ] water the ferns'))]],
    },
  ]);
});

test('only web and mail addresses open, and an image is a link by its words', () => {
  const link = (href: string, words: string): ReplyInline => ({
    kind: 'link',
    href,
    children: [text(words)],
  });

  expect(shown('[docs](https://example.com/a)')).toEqual([
    paragraph(link('https://example.com/a', 'docs')),
  ]);
  expect(shown('<mailto:me@example.com>')).toEqual([
    paragraph(link('mailto:me@example.com', 'mailto:me@example.com')),
  ]);
  expect(shown('![The porch](https://example.com/p.png)')).toEqual([
    paragraph(link('https://example.com/p.png', 'The porch')),
  ]);
  expect(shown('[run](javascript:alert(1))')).toEqual([paragraph(text('run'))]);
  expect(shown('[**bold** file](/work/porch.ts:12)')).toEqual([
    paragraph({ kind: 'strong', children: [text('bold')] }, text(' file')),
  ]);
  expect(shown('![The porch](/work/porch.png)')).toEqual([paragraph(text('The porch'))]);
  expect(shown('[](https://example.com/a)')).toEqual([
    paragraph(link('https://example.com/a', 'https://example.com/a')),
  ]);
  expect(shown('[![The porch](https://example.com/p.png)](https://example.com/a)')).toEqual([
    paragraph(link('https://example.com/a', 'The porch')),
  ]);
});

test('code that wraps in the source stays on one line', () => {
  expect(shown('`git push\n--force`')).toEqual([
    paragraph({ kind: 'code', text: 'git push --force' }),
  ]);
});

const inside = (part: ReplyBlock | ReplyInline) => {
  if (part.kind === 'quote') return part.blocks;

  if (part.kind === 'list') return part.items.flat();

  return 'children' in part ? part.children : [];
};

const depthOf = (parts: readonly (ReplyBlock | ReplyInline)[]): number =>
  Math.max(0, ...parts.map((part) => (part.kind === 'paragraph' ? 0 : 1) + depthOf(inside(part))));

test('nesting and tables stop growing where an old tablet would stall, and the rest stays readable', () => {
  for (const deep of [
    `${'> '.repeat(900)}deep`,
    `${'- '.repeat(40)}deep`,
    `${'**a *b '.repeat(20)}deep${'* c** '.repeat(20)}`,
  ]) {
    const blocks = shown(deep);

    expect(depthOf(blocks)).toBe(7);
    expect(JSON.stringify(blocks)).toContain('deep');
  }

  const [table, rest] = shown(`| a |\n|---|\n${'| x |\n'.repeat(205)}`);

  expect(table?.kind === 'table' && table.rows).toHaveLength(199);
  expect(rest?.kind === 'paragraph' && rest.children.filter(({ kind }) => kind === 'text')).toEqual(
    Array.from({ length: 6 }, () => text('| x |')),
  );

  expect(
    JSON.stringify(shown(`${'**a *b '.repeat(3)}me@example.com${'* c** '.repeat(3)}`)),
  ).toContain('"text":"me@example.com"');

  const quoted = shown(`> | a |\n> |---|\n${'> | x |\n'.repeat(205)}`);

  expect(quoted).toEqual([{ kind: 'quote', blocks: [table, rest] }]);

  const wide = `${'| a '.repeat(13)}|\n${'|---'.repeat(13)}|`;

  expect(shown(wide)).toEqual([
    paragraph(
      ...wide
        .split('\n')
        .flatMap((line, at) => [...(at ? [{ kind: 'break' as const }] : []), text(line)]),
    ),
  ]);
});
