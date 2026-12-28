import type { AskedQuestion } from '@visor/shared/agents/ask-question';
import type { Message } from '@visor/shared/chats/transcript';
import { lastAssistantText } from '@visor/shared/chats/turn';
import { localImagePath } from '@visor/shared/images/local-images';
import { parseVoiceMessage } from '@visor/shared/speech/speech';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { toolOutputText } from '@visor/shared/tools/tool-output';
import type { Code, Nodes, Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

import { clip } from '~/server/chats/text';

/** Discord rejects longer messages. */
const LIMIT = 2000;

/** Discord takes up to ten files a message. */
const MAX_FILES = 10;

const parse = (text: string): Root =>
  fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

const offsets = (node: Nodes) => [node.position?.start.offset ?? 0, node.position?.end.offset ?? 0];

// Discord can't draw tables, so each row becomes a bold heading over its values, like Hermes.
const tableToBullets = (rows: string[][]) => {
  const [headers = [], ...body] = rows;

  return body
    .map((values, index) => {
      const heading = values[0] || `Row ${index + 1}`;

      const bullets = headers
        .slice(1)
        .map((header, column) => `• ${header}: ${values[column + 1] ?? ''}`);

      return [`**${heading}**`, ...bullets].join('\n');
    })
    .join('\n\n');
};

// oxlint-disable-next-line visor/comments -- Discord reads its own markdown dialect
// Rewrites only the nodes Discord can't show, splicing them into the source, so everything else
// keeps the dialect Discord reads (bare links, `__underline__`, `<@id>` mentions) as written.
const between = (source: string, from: number, to: number, nodes: readonly Nodes[]): string => {
  let out = '';
  let at = from;

  for (const node of nodes) {
    const [start, end] = offsets(node);

    out += source.slice(at, start) + rewrite(source, node);
    at = end;
  }

  return out + source.slice(at, to);
};

const inside = (source: string, nodes: readonly Nodes[]) => {
  const first = nodes[0];
  const last = nodes.at(-1);

  return first && last ? between(source, offsets(first)[0], offsets(last)[1], nodes) : '';
};

const rewrite = (source: string, node: Nodes): string => {
  const [start, end] = offsets(node);

  switch (node.type) {
    case 'table':
      return tableToBullets(
        node.children.map((row) =>
          row.children.map((cell) => inside(source, cell.children).trim()),
        ),
      );
    case 'heading':
      return node.depth >= 4
        ? `**${inside(source, node.children)}**`
        : between(source, start, end, node.children);
    // oxlint-disable-next-line visor/comments -- Discord does not render thematic breaks
    // Discord shows rules as text.
    case 'thematicBreak':
      return '';
    case 'image':
      return localImagePath(node.url) ? '' : `[${node.alt || node.url}](${node.url})`;
    default:
      return 'children' in node
        ? between(source, start, end, node.children)
        : source.slice(start, end);
  }
};

export const discordMarkdown = (text: string) =>
  rewrite(text, parse(text))
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();

const codeAt = (node: Nodes, offset: number): Code | undefined => {
  const [start, end] = offsets(node);

  if (offset <= start || offset >= end) return undefined;

  if (node.type === 'code') return node;

  return 'children' in node
    ? node.children.reduce<Code | undefined>(
        (found, child) => found ?? codeAt(child, offset),
        undefined,
      )
    : undefined;
};

const FENCE = /^(`{3,}|~{3,})[^\n]*/;

const fenceAt = (text: string, cut: number) => {
  const code = codeAt(parse(text), cut);
  const match = code && FENCE.exec(text.slice(offsets(code)[0]));

  return match?.[1] ? { open: match[0].trimEnd(), close: match[1] } : undefined;
};

export const chunks = (text: string) => {
  const pieces: string[] = [];
  let rest = text.trim();

  while (rest.length > LIMIT) {
    const window = rest.slice(0, LIMIT - 20);

    const cut =
      [window.lastIndexOf('\n\n'), window.lastIndexOf('\n'), window.lastIndexOf(' ')].find(
        (index) => index > LIMIT / 2,
      ) ?? window.length;

    const piece = rest.slice(0, cut).trimEnd();
    const fence = fenceAt(rest, cut);

    pieces.push(fence ? `${piece}\n${fence.close}` : piece);
    rest = `${fence ? `${fence.open}\n` : ''}${rest.slice(cut).trimStart()}`;
  }

  return rest ? [...pieces, rest] : pieces;
};

export const replyText = (messages: Message[]) => {
  const reply = lastAssistantText(messages);

  if (reply) return discordMarkdown(reply);

  const error = messages.findLast((message) => message.error && message.text.trim());

  return error ? `⚠️ Visor ran into a problem: ${error.text.trim()}` : '';
};

const localImages = (node: Nodes): string[] => {
  if (node.type === 'image') {
    // Markdown links escape spaces and the like, so `%20` in a path is a space on disk.
    const file = localImagePath(node.url);

    return file ? [file] : [];
  }

  return 'children' in node ? node.children.flatMap(localImages) : [];
};

export const replyImages = (messages: Message[]) =>
  [...new Set(localImages(parse(lastAssistantText(messages) ?? '')))].slice(0, MAX_FILES);

export const voiceNotes = (messages: Message[]) =>
  messages.flatMap((message) => {
    if (
      message.toolName !== TOOL_NAMES.voice_note ||
      message.toolPhase !== 'result' ||
      message.error
    ) {
      return [];
    }

    const note = parseVoiceMessage(toolOutputText(message.text));

    return note?.words ? [note.words] : [];
  });

export const questionText = ({ question, options }: AskedQuestion) =>
  [
    `❓ **${question}**`,
    ...options.map(
      (option, index) =>
        `${index + 1}. ${option.label}${option.description ? `: ${option.description}` : ''}`,
    ),
    '',
    'Pick one, or reply with your own answer.',
  ].join('\n');

/** Discord caps button labels at 80 characters. */
export const buttonLabel = (index: number, label: string) => {
  const text = `${index + 1}. ${label}`;

  return clip(text, 80);
};
