import type { FrameChat, FrameChatWords } from '@visor/frame-shared/wire/frame';
import type { ReplyBlock, ReplyInline } from '@visor/frame-shared/wire/reply';
import { LRUCache } from 'lru-cache';
import type { Nodes, PhrasingContent, RootContent, Table } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

// oxlint-disable-next-line visor/comments -- the wall tablet runs Android 6
/** The frame draws each level as another view, and an old tablet has little room to stack them. */
const MAX_DEPTH = 6;
const MAX_COLUMNS = 12;
const MAX_CELLS = 200;

const LEFT_AS_TEXT = {
  disable: {
    null: [
      'codeIndented',
      'definition',
      'gfmFootnoteDefinition',
      'htmlFlow',
      'htmlText',
      'setextUnderline',
      'tasklistCheck',
    ],
  },
};

const STYLES = { strong: 'strong', emphasis: 'em', delete: 'strike' } as const;

const opens = (href: string) => /^(?:https?:\/\/|mailto:)./i.test(href);

const lines = (text: string): ReplyInline[] =>
  text
    .split(/\r\n?|\n/)
    .flatMap((line, index): ReplyInline[] => [
      ...(index ? [{ kind: 'break' as const }] : []),
      ...(line ? [{ kind: 'text' as const, text: line }] : []),
    ]);

const between = (source: string, first: Nodes | undefined, last: Nodes | undefined) => {
  const { column = 1, offset = 0 } = first?.position?.start ?? {};
  const markers = new RegExp(`^[ \\t>]{0,${column - 1}}`);

  return source
    .slice(offset, last?.position?.end.offset ?? 0)
    .split(/\r\n?|\n/)
    .map((line, index) => (index ? line.replace(markers, '') : line))
    .join('\n');
};

const orAddress = (children: ReplyInline[], url: string): ReplyInline[] =>
  children.some((child) => child.kind !== 'text' || child.text.trim())
    ? children
    : [{ kind: 'text', text: url }];

const inlinesOf = (
  source: string,
  nodes: readonly PhrasingContent[],
  depth = 0,
  linked = false,
): ReplyInline[] =>
  nodes.flatMap((node): ReplyInline[] => {
    if (node.type === 'text') return lines(node.value);

    if (node.type === 'inlineCode') {
      return [{ kind: 'code', text: node.value.replaceAll(/\r\n?|\n/g, ' ') }];
    }

    if (node.type === 'break') return [{ kind: 'break' }];

    if (node.type === 'image') {
      const children: ReplyInline[] = [{ kind: 'text', text: node.alt || node.url }];

      return !linked && opens(node.url) ? [{ kind: 'link', href: node.url, children }] : children;
    }

    if (depth >= MAX_DEPTH && node.position) return lines(between(source, node, node));

    if (node.type === 'strong' || node.type === 'emphasis' || node.type === 'delete') {
      return [
        { kind: STYLES[node.type], children: inlinesOf(source, node.children, depth + 1, linked) },
      ];
    }

    if (node.type === 'link') {
      const children = orAddress(inlinesOf(source, node.children, depth + 1, true), node.url);

      return opens(node.url) ? [{ kind: 'link', href: node.url, children }] : children;
    }

    return lines(between(source, node, node));
  });

const tableOf = (source: string, table: Table): ReplyBlock[] => {
  const { align, children } = table;
  const [head, ...body] = children;
  const columns = head?.children.length ?? 0;

  if (!columns || columns > MAX_COLUMNS) {
    return [{ kind: 'paragraph', children: lines(between(source, table, table)) }];
  }

  const most = Math.floor(MAX_CELLS / columns) - 1;
  const rest = body.slice(most);

  const [first = [], ...rows] = [head, ...body.slice(0, most)].map((row) =>
    Array.from({ length: columns }, (_, column) => {
      const side = align?.[column];

      return {
        ...(side ? { align: side } : {}),
        children: inlinesOf(source, row?.children[column]?.children ?? []),
      };
    }),
  );

  return [
    { kind: 'table', head: first, rows },
    ...(rest.length
      ? [{ kind: 'paragraph' as const, children: lines(between(source, rest[0], rest.at(-1))) }]
      : []),
  ];
};

const blocksOf = (source: string, nodes: readonly RootContent[], depth = 0): ReplyBlock[] =>
  nodes.flatMap((node): ReplyBlock[] => {
    if (node.type === 'paragraph') {
      return [{ kind: 'paragraph', children: inlinesOf(source, node.children) }];
    }

    if (node.type === 'heading') {
      return [{ kind: 'heading', level: node.depth, children: inlinesOf(source, node.children) }];
    }

    if (node.type === 'code') return [{ kind: 'code', text: node.value }];

    if (node.type === 'thematicBreak') return [{ kind: 'rule' }];

    if (node.type === 'table') return tableOf(source, node);

    if (depth < MAX_DEPTH && node.type === 'blockquote') {
      return [{ kind: 'quote', blocks: blocksOf(source, node.children, depth + 1) }];
    }

    if (depth < MAX_DEPTH && node.type === 'list') {
      return [
        {
          kind: 'list',
          ordered: Boolean(node.ordered),
          start: node.start ?? 1,
          items: node.children.map((item) => blocksOf(source, item.children, depth + 1)),
        },
      ];
    }

    return [{ kind: 'paragraph', children: lines(between(source, node, node)) }];
  });

const replyBlocks = (source: string) =>
  blocksOf(
    source,
    fromMarkdown(source, {
      extensions: [gfm({ singleTilde: false }), LEFT_AS_TEXT],
      mdastExtensions: [gfmFromMarkdown()],
    }).children,
  );

const read = new LRUCache<string, ReplyBlock[]>({ max: 200, memoMethod: replyBlocks });

export const drawnChat = (chat: FrameChatWords): FrameChat => ({
  ...chat,
  messages: chat.messages.map(({ text, ...message }) => ({ ...message, blocks: read.memo(text) })),
});
