import { jiraAttachmentId } from '@visor/shared/jira/jira-attachments';
import { JsonObjectSchema } from '@visor/shared/wire';
import type {
  Association,
  Definition,
  Link,
  ListItem,
  Nodes,
  Parent,
  PhrasingContent,
  RootContent,
} from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import * as z from 'zod/mini';

type Mark = { type: string; attrs?: Record<string, unknown> };

export type AdfNode = {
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

const footnoteMark = ({ label, identifier }: Association) => `[${label ?? identifier}]`;

const WEB_ADDRESS = /^https?:\/\//i;

const linked = (marks: Mark[], url: string): Mark[] =>
  WEB_ADDRESS.test(url) && !marks.some((mark) => mark.type === 'link')
    ? [...marks, { type: 'link', attrs: { href: url } }]
    : marks;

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

      if (WEB_ADDRESS.test(node.url) && autolinked(node)) {
        return [{ type: 'inlineCard', attrs: { url: node.url } }];
      }

      return node.children.flatMap((child) => inline(child, linked(marks, node.url)));
    }
    case 'image':
      return text(node.alt || node.url, linked(marks, node.url));
    case 'footnoteReference':
      return text(footnoteMark(node), marks);
    default:
      return 'value' in node && typeof node.value === 'string' ? text(node.value, marks) : [];
  }
};

const paragraph = (children: PhrasingContent[]): AdfNode => ({
  type: 'paragraph',
  content: children.flatMap((child) => inline(child)),
});

export type AdfMedia = ReadonlyMap<string, AdfNode>;

const MarkSchema = z.looseObject({ type: z.string(), attrs: z.optional(JsonObjectSchema) });

export const AdfNodeSchema: z.ZodMiniType<AdfNode> = z.looseObject({
  type: z.string(),
  text: z.optional(z.string()),
  attrs: z.optional(JsonObjectSchema),
  marks: z.optional(z.array(MarkSchema)),
  get content() {
    return z.optional(z.array(AdfNodeSchema));
  },
});

const trimmed = (run: PhrasingContent[]) => {
  const parts = run.filter(
    (child, index) => child.type !== 'break' || (index && index < run.length - 1),
  );

  const first = parts[0];

  if (first?.type === 'text') parts[0] = { ...first, value: first.value.trimStart() };

  const last = parts.at(-1);

  if (last?.type === 'text') parts[parts.length - 1] = { ...last, value: last.value.trimEnd() };

  return parts;
};

const lines = (children: PhrasingContent[], media: AdfMedia) => {
  const blocks: AdfNode[] = [];
  let run: PhrasingContent[] = [];

  const flush = () => {
    const line = paragraph(trimmed(run));

    if (line.content?.length) blocks.push(line);

    run = [];
  };

  for (const child of children) {
    const id = child.type === 'image' ? jiraAttachmentId(child.url) : undefined;
    const node = id && media.get(id);

    if (node) {
      flush();
      blocks.push(structuredClone(node));
    } else run.push(child);
  }

  flush();

  return blocks;
};

// Jira wants something in every item, so an empty one holds an empty paragraph.
const listItem = (item: ListItem, media: AdfMedia): AdfNode => {
  const content = item.children.flatMap((child) => block(child, media));

  return { type: 'listItem', content: content.length ? content : [{ type: 'paragraph' }] };
};

const block = (node: RootContent | Nodes, media: AdfMedia): AdfNode[] => {
  switch (node.type) {
    case 'paragraph':
      return lines(node.children, media);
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
    case 'blockquote': {
      const content = node.children.flatMap((child) => block(child, media));

      return content.length ? [{ type: 'blockquote', content }] : [];
    }
    case 'list':
      return [
        {
          type: node.ordered ? 'orderedList' : 'bulletList',
          ...(node.ordered && node.start !== null && node.start !== undefined && node.start !== 1
            ? { attrs: { order: node.start } }
            : {}),
          content: node.children.map((item) => listItem(item, media)),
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
    case 'footnoteDefinition': {
      const [first, ...rest] = node.children;
      const mark = footnoteMark(node);

      if (first?.type === 'paragraph') {
        const start = { type: 'text' as const, value: `${mark} ` };

        return [{ ...first, children: [start, ...first.children] }, ...rest].flatMap((child) =>
          block(child, media),
        );
      }

      const content = node.children.flatMap((child) => block(child, media));

      return content.length ? [{ type: 'paragraph', content: text(mark, []) }, ...content] : [];
    }
    case 'html':
      return [{ type: 'paragraph', content: text(node.value, []) }];
    default:
      return [];
  }
};

const definitionsIn = (parent: Parent): Definition[] =>
  parent.children.flatMap((child) => {
    if (child.type === 'definition') return [child];

    return 'children' in child ? definitionsIn(child) : [];
  });

const resolveReferences = (parent: Parent, definitions: readonly Definition[]) => {
  parent.children = parent.children.map((child): RootContent => {
    if ('children' in child) resolveReferences(child, definitions);

    if (child.type !== 'linkReference' && child.type !== 'imageReference') return child;

    const url = definitions.find(({ identifier }) => identifier === child.identifier)?.url ?? '';

    return child.type === 'linkReference'
      ? { type: 'link', url, children: child.children }
      : { type: 'image', url, alt: child.alt };
  });
};

export const markdownToAdf = (markdown: string, media: AdfMedia = new Map()) => {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });

  resolveReferences(tree, definitionsIn(tree));

  return {
    type: 'doc',
    version: 1,
    content: tree.children.flatMap((child) => block(child, media)),
  };
};
