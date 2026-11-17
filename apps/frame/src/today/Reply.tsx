import type { CSSProperties, ReactNode } from 'react';

import { type Align, type Block, type Inline, parseMarkdown } from './markdown';

// A reply's looks are inline, in `em` so they follow the reply's size at the owner's scale: the
// frame's stylesheets are at their budget. The native frame draws the same sizes in
// `ui/MarkdownView.kt`.

/** Between two blocks, as the native frame's paragraph gap. */
const GAP = '0.8em';

/** Between two items of a list, so one that wraps reads apart from the next. */
const ITEM: CSSProperties = { marginTop: '0.25em' };

const MONO = 'var(--font-mono)';

/** Code a step smaller than the words, never under the frame's 16 px. */
const CODE_SIZE = 'max(16px, 0.9em)';

const PLAIN: CSSProperties = { margin: 0 };

const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

const HEADING_SIZES = ['1.3em', '1.15em', '1.05em'];

const LIST: CSSProperties = { margin: 0, paddingLeft: '1.5em' };

/** A bullet list's markers by how many lists it's in, as the native frame draws them. */
const BULLETS = ['disc', 'circle', 'square'] as const;

const QUOTE: CSSProperties = {
  margin: 0,
  paddingLeft: '0.8em',
  borderLeft: '3px solid var(--border-strong)',
  color: 'var(--muted)',
};

// A line across the middle of a line's height, as the native frame draws it.
const RULE: CSSProperties = {
  height: '1.55em',
  margin: 0,
  border: 0,
  background:
    'linear-gradient(var(--border-subtle), var(--border-subtle)) center / 100% 1px no-repeat',
};

/** What code sits on: the panel in a reply, the background in the owner's bubble. */
export type Ground = 'panel' | 'bg';

// Inline code as the app shows it: the theme's string color on a rounded ground, a little room
// either side. Where it wraps, each piece ends square.
const codeLook = (ground: Ground): CSSProperties => ({
  padding: '0.05em 0.28em',
  borderRadius: '0.3em',
  background: `var(--${ground})`,
  color: 'var(--string)',
  fontFamily: MONO,
  fontSize: CODE_SIZE,
});

const preLook = (ground: Ground): CSSProperties => ({
  margin: 0,
  padding: '0.6em 0.8em',
  overflowX: 'auto',
  border: '1px solid var(--border-subtle)',
  borderRadius: '0.6em',
  background: `var(--${ground})`,
  fontFamily: MONO,
  fontSize: CODE_SIZE,
  lineHeight: 1.45,
  whiteSpace: 'pre',
});

const SCROLLS: CSSProperties = { overflowX: 'auto' };

const TABLE: CSSProperties = { borderCollapse: 'collapse' };

const CELL: CSSProperties = {
  padding: '0.4em 0.6em',
  border: '1px solid var(--border-subtle)',
  lineHeight: 1.3,
  verticalAlign: 'top',
};

const HEAD_CELL: CSSProperties = { ...CELL, background: 'var(--panel-light)', fontWeight: 600 };

// A cell as wide as its words, wrapping past 19em.
const CELL_WORDS: CSSProperties = {
  width: 'max-content',
  maxWidth: '19em',
  overflowWrap: 'anywhere',
};

// Taller to a finger than it looks: the padding doesn't move the lines.
const LINK: CSSProperties = {
  margin: '-0.4em 0',
  padding: '0.4em 0',
  color: 'var(--accent)',
  textDecoration: 'underline',
  cursor: 'pointer',
};

/** A tapped link: where it points and its words. */
export type TappedLink = { href: string; words: string };

/** What a tapped link does: `ChatDetail` decides. */
export type OpenLink = (link: TappedLink) => void;

/** A link's words as plain text, for its card. */
const plain = (inlines: readonly Inline[]): string =>
  inlines
    .map((inline) =>
      inline.kind === 'text' || inline.kind === 'code'
        ? inline.text
        : inline.kind === 'break'
          ? ' '
          : plain(inline.children),
    )
    .join('');

const STYLED = { strong: 'strong', em: 'em', strike: 's' } as const;

/** What a reply's words need: what a tapped link does, and the ground its code sits on. */
type Words = { onLink: OpenLink; ground: Ground };

const inlines = (list: readonly Inline[], words: Words): ReactNode =>
  list.map((inline, index) => {
    switch (inline.kind) {
      case 'text':
        return inline.text;
      case 'break':
        return <br key={index} />;
      case 'code':
        return (
          <code key={index} style={codeLook(words.ground)}>
            {inline.text}
          </code>
        );
      case 'strong':
      case 'em':
      case 'strike': {
        const Tag = STYLED[inline.kind];

        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- A reply's parts never reorder: it's read once from its text.
        return <Tag key={index}>{inlines(inline.children, words)}</Tag>;
      }
      case 'link': {
        const open = () => words.onLink({ href: inline.href, words: plain(inline.children) });

        return (
          // Not an anchor: the frame has no browser, and a tap must never leave the page.
          <span
            // oxlint-disable-next-line react-doctor/no-array-index-as-key -- A reply's parts never reorder: it's read once from its text.
            key={index}
            // oxlint-disable-next-line react-doctor/prefer-tag-over-role -- An <a> needs an address to go to, and a tap here must never leave the page.
            role="link"
            tabIndex={0}
            style={LINK}
            onClick={open}
            onKeyDown={(event) => {
              if (event.key === 'Enter') open();
            }}
          >
            {inlines(inline.children, words)}
          </span>
        );
      }
    }
  });

const cellStyle = (base: CSSProperties, align: Align): CSSProperties =>
  align ? { ...base, textAlign: align } : base;

const table = (
  block: Extract<Block, { kind: 'table' }>,
  words: Words,
  style: CSSProperties,
  key: number,
) => (
  <div key={key} style={{ ...SCROLLS, ...style }}>
    <table style={TABLE}>
      <thead>
        <tr>
          {block.head.map((cell, column) => (
            <th key={column} style={cellStyle(HEAD_CELL, block.align[column])}>
              <div style={CELL_WORDS}>{inlines(cell, words)}</div>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {block.rows.map((row, at) => (
          <tr key={at}>
            {row.map((cell, column) => (
              <td key={column} style={cellStyle(CELL, block.align[column])}>
                <div style={CELL_WORDS}>{inlines(cell, words)}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Where blocks sit: inside how many lists, and right in a list's item. */
type Around = Words & { lists: number; item: boolean };

const block = (each: Block, around: Around, gap: boolean, key: number): ReactNode => {
  const style = gap ? { ...PLAIN, marginTop: GAP } : PLAIN;

  switch (each.kind) {
    case 'paragraph':
      return (
        <p key={key} style={style}>
          {inlines(each.children, around)}
        </p>
      );
    case 'heading': {
      const Tag = HEADINGS[each.level - 1] ?? 'h6';
      const fontSize = HEADING_SIZES[Math.min(each.level, 3) - 1];

      return (
        <Tag key={key} style={{ ...style, fontSize, fontWeight: 600, lineHeight: 1.3 }}>
          {inlines(each.children, around)}
        </Tag>
      );
    }
    case 'code':
      return (
        <pre key={key} style={{ ...preLook(around.ground), ...style }}>
          {each.text}
        </pre>
      );
    case 'list': {
      const inside = { ...around, lists: around.lists + 1, item: true };

      const items = each.items.map((item, at) => (
        <li key={at} style={at > 0 ? ITEM : undefined}>
          {blocks(item, inside)}
        </li>
      ));

      // Set here, as the conversation is a list itself.
      const listStyleType = each.ordered ? 'decimal' : BULLETS[Math.min(around.lists, 2)];

      return each.ordered ? (
        <ol key={key} start={each.start} style={{ ...LIST, ...style, listStyleType }}>
          {items}
        </ol>
      ) : (
        <ul key={key} style={{ ...LIST, ...style, listStyleType }}>
          {items}
        </ul>
      );
    }
    case 'quote':
      return (
        <blockquote key={key} style={{ ...QUOTE, ...style }}>
          {blocks(each.blocks, { ...around, item: false })}
        </blockquote>
      );
    case 'rule':
      return <hr key={key} style={{ ...RULE, ...style }} />;
    case 'table':
      return table(each, around, style, key);
  }
};

// A list right in an item sits under its words, as a tight list's does.
const blocks = (list: readonly Block[], around: Around): ReactNode =>
  list.map((each, at) => block(each, around, at > 0 && !(around.item && each.kind === 'list'), at));

/**
 * A message from its markdown: one of Visor's replies, or the owner's in its bubble. The React
 * Compiler keeps the parse while `text` stays the same, so a poll that brings the same message
 * again doesn't read it again.
 */
export const Reply = ({
  text,
  onLink,
  ground = 'panel',
}: {
  text: string;
  onLink: OpenLink;
  ground?: Ground;
}) => {
  const parsed = parseMarkdown(text);

  return <div>{blocks(parsed, { onLink, ground, lists: 0, item: false })}</div>;
};
