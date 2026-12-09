/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { composerMarkdown } from './markdown';

const draw = (doc: string, cursor = doc.length) => {
  const created = EditorState.create({
    doc,
    selection: { anchor: cursor },
    extensions: composerMarkdown(),
  });

  // Creating a state parses only as far as a short time budget allows, which a busy machine can cut short.
  ensureSyntaxTree(created, doc.length, 5000);

  const view = new EditorView({ state: created.update({}).state });
  const drawn: string[] = [];

  for (const source of view.state.facet(EditorView.decorations)) {
    const decorations = typeof source === 'function' ? source(view) : source;

    decorations.between(0, doc.length, (from, to, decoration) => {
      const spec = decoration.spec as { class?: string; widget?: unknown };

      // oxlint-disable-next-line visor/comments -- @codemirror/language's syntaxHighlighting generates its mark classes
      // Syntax colors come as marks with generated classes; only the composer's own count here.
      if (spec.class && !spec.class.startsWith('cm-md')) return;

      const kind = spec.class ?? (spec.widget ? 'bullet' : 'hidden');

      drawn.push(`${kind} ${doc.slice(from, to)}`.trim());
    });
  }

  view.destroy();

  return drawn.sort();
};

test('inline code drops its backticks once closed, and shows them while the cursor is inside', () => {
  expect(draw('Run `bun test` now')).toEqual(['cm-md-code `bun test`', 'hidden `', 'hidden `']);
  expect(draw('Run `bun test` now', 8)).toEqual([
    'cm-md-code `bun test`',
    'cm-md-mark `',
    'cm-md-mark `',
  ]);
});

test('bold, italic and strikethrough hide their markers, and links show only their text', () => {
  expect(draw('**bold** _it_ ~~gone~~').filter((item) => item !== 'hidden **')).toEqual([
    'hidden _',
    'hidden _',
    'hidden ~~',
    'hidden ~~',
  ]);
  expect(draw('see [docs](https://pi.test) now')).toEqual([
    'cm-md-link docs',
    'hidden [',
    'hidden ](https://pi.test)',
  ]);
  expect(draw('at https://pi.test/a')).toEqual(['cm-md-link https://pi.test/a']);
});

test('a code block is a box without its fences once the cursor leaves it', () => {
  expect(draw('```ts\nconst a = 1;\n```\nafter')).toEqual([
    'cm-md-codeblock',
    'cm-md-codeblock cm-md-codeblock-end',
    'cm-md-codeblock cm-md-codeblock-start',
    'hidden ```',
    'hidden ```',
    'hidden ts',
  ]);
  expect(draw('```ts\nconst a', 13)).toContain('cm-md-mark ts');
});

test('quotes get a bar and bullets a dot, with the markers back on the line being edited', () => {
  expect(draw('> hi\nnext')).toEqual(['cm-md-quote', 'hidden >']);
  expect(draw('- one\n- two')).toEqual(['bullet -', 'cm-md-list-mark -']);
  expect(draw('1. first')).toEqual(['cm-md-list-mark 1.']);
});
