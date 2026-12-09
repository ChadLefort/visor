import type { Align, Block, Inline } from './markdown';

const escape = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const TAGS = { strong: 'b', em: 'i', strike: 's' } as const;

const describeInline = (inlines: readonly Inline[]): string =>
  inlines
    .map((inline) => {
      switch (inline.kind) {
        case 'text':
          return escape(inline.text);
        case 'code':
          return `<code>${escape(inline.text)}</code>`;
        case 'break':
          return '<br>';
        case 'link':
          return `<a href="${escape(inline.href)}">${describeInline(inline.children)}</a>`;
        default:
          return `<${TAGS[inline.kind]}>${describeInline(inline.children)}</${TAGS[inline.kind]}>`;
      }
    })
    .join('');

const describeCells = (tag: string, cells: readonly Inline[][], align: readonly Align[]) =>
  `<tr>${cells
    .map((cell, column) => {
      const side = align[column];

      return `<${tag}${side ? ` align="${side}"` : ''}>${describeInline(cell)}</${tag}>`;
    })
    .join('')}</tr>`;

const describeBlock = (block: Block): string => {
  switch (block.kind) {
    case 'paragraph':
      return `<p>${describeInline(block.children)}</p>`;
    case 'heading':
      return `<h${block.level}>${describeInline(block.children)}</h${block.level}>`;
    case 'code':
      return `<pre${block.lang ? ` lang="${escape(block.lang)}"` : ''}>${escape(block.text)}</pre>`;
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : '';

      return `<${tag}${start}>${block.items.map((item) => `<li>${describeMarkdown(item)}</li>`).join('')}</${tag}>`;
    }
    case 'quote':
      return `<blockquote>${describeMarkdown(block.blocks)}</blockquote>`;
    case 'rule':
      return '<hr>';
    case 'table':
      return `<table>${describeCells('th', block.head, block.align)}${block.rows.map((row) => describeCells('td', row, block.align)).join('')}</table>`;
  }
};

export const describeMarkdown = (blocks: readonly Block[]): string =>
  blocks.map(describeBlock).join('');
