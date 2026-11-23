import type {
  InlineNode,
  InlineParseContext,
  MarkdownExtension,
  ParseOptions,
  UrlTransform,
} from '@tanstack/markdown';
import { streamingMarkdownExtension } from '@tanstack/markdown/extensions/streaming';
import { fileAt, MENTION_TOKEN, mentionStartsAt } from '@visor/shared/mentions';
import { decodeNamedCharacterReference } from 'decode-named-character-reference';

// TanStack's own screen drops executable schemes but keeps tel:, so links also have to be web,
// mail or relative.
const safeUrl: UrlTransform = (_url, _kind, screened) =>
  /^(?:https?|mailto):/i.test(screened) || !/^[\w+.-]+:/.test(screened) ? screened : '';

const WORD_BEFORE = /[\p{L}\p{N}_]/u;

/** What starts a bare web address, which reads as a link once anything follows it. */
export const LINK_SCHEME = /https?:\/\//i;

const BARE_URL = new RegExp(`${LINK_SCHEME.source}[^\\s<>\`"]+`, 'iy');
const ANGLE_URL = /<(https?:\/\/[^\s<>]+)>/iy;
const TRAILING = /[.,:;!?*_~'"]+$/;

const count = (text: string, character: string) => text.split(character).length - 1;

// Like GitHub, punctuation ending a sentence isn't part of the URL, and a closing parenthesis is
// only when the URL opened one.
const trimUrl = (url: string) => {
  let trimmed = url.replace(TRAILING, '');

  while (trimmed.endsWith(')') && count(trimmed, '(') < count(trimmed, ')'))
    trimmed = trimmed.slice(0, -1).replace(TRAILING, '');

  return trimmed;
};

const matchUrl = ({ source, index }: InlineParseContext) => {
  ANGLE_URL.lastIndex = index;

  const angle = ANGLE_URL.exec(source);

  if (angle?.[1]) return { url: angle[1], length: angle[0].length };

  if (index > 0 && WORD_BEFORE.test(source[index - 1] ?? '')) return;

  BARE_URL.lastIndex = index;

  const bare = BARE_URL.exec(source)?.[0];
  const url = bare && trimUrl(bare);

  return url ? { url, length: url.length } : undefined;
};

/** Bare and angle-bracketed web addresses become links, the way GitHub shows them. */
const AUTOLINKS: MarkdownExtension = {
  name: 'autolinks',
  inlineParser: {
    markers: 'hH<',
    parse: (context) => {
      if (context.inLink) return;

      const match = matchUrl(context);

      if (!match || !URL.canParse(match.url)) return;

      const href = context.options.urlTransform?.(match.url, 'link', match.url) ?? match.url;

      if (!href) return;

      return {
        node: { type: 'link', href, children: [{ type: 'text', value: match.url }] },
        length: match.length,
      };
    },
  },
};

const mapText =
  (map: (value: string) => InlineNode[]) =>
  (nodes: InlineNode[]): InlineNode[] =>
    nodes.flatMap((node): InlineNode[] => {
      if (node.type === 'text') return map(node.value);

      if ('children' in node) return [{ ...node, children: mapText(map)(node.children) }];

      return [node];
    });

const CHARACTER_REFERENCE = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([A-Za-z][A-Za-z\d]{1,31}));/g;

const decodeReference = (reference: string, decimal?: string, hex?: string, name?: string) => {
  if (name) return decodeNamedCharacterReference(name) || reference;

  const code = decimal ? Number(decimal) : Number.parseInt(hex ?? '', 16);
  const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);

  return valid ? String.fromCodePoint(code) : '�';
};

/** `&amp;`, `&#169;` and the rest read as their characters, as CommonMark has them. */
const ENTITIES: MarkdownExtension = {
  name: 'entities',
  transformInline: mapText((value) => [
    { type: 'text', value: value.replace(CHARACTER_REFERENCE, decodeReference) },
  ]),
};

/** Every line break is kept, the way people type messages. */
const SOFT_BREAKS: MarkdownExtension = {
  name: 'soft-breaks',
  transformInline: mapText((text) =>
    text
      .split(/[\t ]*\n[\t ]*/)
      .flatMap((value, index): InlineNode[] => [
        ...(index > 0 ? [{ type: 'break' as const }] : []),
        ...(value ? [{ type: 'text' as const, value }] : []),
      ]),
  ),
};

const TOKEN_AT = new RegExp(MENTION_TOKEN.source, 'uy');

/**
 * `@` tokens become `pi-mention` elements, which draw a chip for what they mention. The message's
 * attached files go first, since a path can hold what other tokens can't.
 */
const mentionsExtension = (files: readonly string[]): MarkdownExtension => ({
  name: 'mentions',
  inlineParser: {
    markers: '@',
    parse: ({ source, index, inLink }) => {
      if (inLink) return;

      const file = mentionStartsAt(source, index) && fileAt(source, index + 1, files);

      TOKEN_AT.lastIndex = index;

      const token = file ? undefined : TOKEN_AT.exec(source)?.[1];
      const named = file || token;

      if (!named) return;

      const properties: Record<string, string> = file ? { file } : { token: named };

      return {
        node: {
          type: 'inlineComponent',
          name: 'mention',
          tagName: 'pi-mention',
          attributes: {},
          properties,
          children: [{ type: 'text', value: `@${named}` }],
        },
        length: named.length + 1,
      };
    },
  },
});

const STREAMING = streamingMarkdownExtension();

type SyntaxOptions = {
  breaks?: boolean;
  streaming?: boolean;
  html?: boolean;
  /** Draws `@` mentions as chips, with these files attached. */
  mentions?: readonly string[];
};

// No front matter, since a reply opening with a rule isn't metadata, and no heading ids, which
// nothing links to and which would change as a streamed heading grows.
export const parseOptions = ({
  breaks,
  streaming,
  html,
  mentions,
}: SyntaxOptions): ParseOptions => ({
  frontmatter: false,
  headingIds: false,
  allowHtml: html,
  urlTransform: safeUrl,
  extensions: [
    AUTOLINKS,
    ENTITIES,
    ...(breaks ? [SOFT_BREAKS] : []),
    ...(streaming ? [STREAMING] : []),
    ...(mentions ? [mentionsExtension(mentions)] : []),
  ],
});
