import type { Link, ListItem, Nodes, PhrasingContent, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

type Mark = { type: string; attrs?: Record<string, unknown> };

type AdfNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Mark[];
  content?: AdfNode[];
};

const MENTION = /^mention:([\w:-]{1,128})$/;

// An address in angle brackets, `<https://…>`, is a smart link, the way Jira's editor makes one from
// a pasted address. Its source is the address and its two brackets; a bare address has no brackets.
const autolinked = (node: Link) =>
  node.children.length === 1 &&
  node.children[0]?.type === 'text' &&
  node.children[0].value === node.url &&
  (node.position?.end.offset ?? 0) - (node.position?.start.offset ?? 0) === node.url.length + 2;

const text = (value: string, marks: Mark[]): AdfNode[] =>
  value ? [{ type: 'text', text: value, ...(marks.length ? { marks } : {}) }] : [];

const inline = (node: PhrasingContent, marks: Mark[] = []): AdfNode[] => {
  switch (node.type) {
    case 'text':
      return text(node.value, marks);
    case 'strong':
      return node.children.flatMap((child) => inline(child, [...marks, { type: 'strong' }]));
    case 'emphasis':
      return node.children.flatMap((child) => inline(child, [...marks, { type: 'em' }]));
    case 'delete':
      return node.children.flatMap((child) => inline(child, [...marks, { type: 'strike' }]));
    case 'inlineCode':
      return text(node.value, [...marks, { type: 'code' }]);
    case 'break':
      return [{ type: 'hardBreak' }];
    case 'link': {
      const mention = MENTION.exec(node.url);

      if (mention) {
        const label = node.children.map((child) => ('value' in child ? child.value : '')).join('');

        return [
          {
            type: 'mention',
            attrs: { id: mention[1], text: label.startsWith('@') ? label : `@${label}` },
          },
        ];
      }

      if (!/^https?:\/\//i.test(node.url))
        return node.children.flatMap((child) => inline(child, marks));

      if (autolinked(node)) return [{ type: 'inlineCard', attrs: { url: node.url } }];

      return node.children.flatMap((child) =>
        inline(child, [...marks, { type: 'link', attrs: { href: node.url } }]),
      );
    }
    default:
      return 'value' in node && typeof node.value === 'string' ? text(node.value, marks) : [];
  }
};

const paragraph = (children: PhrasingContent[]): AdfNode => ({
  type: 'paragraph',
  content: children.flatMap((child) => inline(child)),
});

// Jira wants something in every item, so an empty one holds an empty paragraph.
const listItem = (item: ListItem): AdfNode => {
  const content = item.children.flatMap(block);

  return { type: 'listItem', content: content.length ? content : [{ type: 'paragraph' }] };
};

const block = (node: RootContent | Nodes): AdfNode[] => {
  switch (node.type) {
    case 'paragraph':
      return [paragraph(node.children)];
    case 'heading':
      return [
        {
          type: 'heading',
          attrs: { level: node.depth },
          content: node.children.flatMap((child) => inline(child)),
        },
      ];
    case 'code':
      return [
        {
          type: 'codeBlock',
          ...(node.lang ? { attrs: { language: node.lang } } : {}),
          content: text(node.value, []),
        },
      ];
    case 'blockquote':
      return [{ type: 'blockquote', content: node.children.flatMap(block) }];
    case 'list':
      return [
        {
          type: node.ordered ? 'orderedList' : 'bulletList',
          ...(node.ordered && node.start != null && node.start !== 1
            ? { attrs: { order: node.start } }
            : {}),
          content: node.children.map(listItem),
        },
      ];
    case 'thematicBreak':
      return [{ type: 'rule' }];
    case 'table':
      // Jira tables need a fixed schema; plain rows keep the content readable.
      return node.children.map((row) =>
        paragraph(
          row.children.flatMap((cell, index) => [
            ...(index ? [{ type: 'text' as const, value: ' | ' }] : []),
            ...cell.children,
          ]),
        ),
      );
    case 'html':
      return [{ type: 'paragraph', content: text(node.value, []) }];
    default:
      return [];
  }
};

// Markdown from the comment or description editor as an Atlassian document, with mentions Jira
// notifies.
export const markdownToAdf = (markdown: string) => {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });

  return { type: 'doc', version: 1, content: tree.children.flatMap(block) };
};
