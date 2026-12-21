import type { ToolCall } from '@earendil-works/pi-ai';
import {
  fauxAssistantMessage,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { CompactionEntry } from '@earendil-works/pi-durable';
import type { EntryDraft } from '@earendil-works/pi-durable';
import { mascotPng, pngChunk } from '@visor/brand/image.node';
import { savedArtifactSentence } from '@visor/shared/chats/artifacts';

import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

import { result } from '../long-chat';
import type { DemoMessage } from '../long-chat';
import type { Scenario } from './scenarios';
import type { ChatShape, EntryShape, Markdown, Picture, Plain } from './shape';

type Pen = { scenario: Scenario; next: () => number };

// oxlint-disable-next-line visor/comments -- Mulberry32
// Mulberry32, a small seeded generator with a full 32-bit period.
const seeded = (seed: number) => {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;

    let mixed = Math.imul(state ^ (state >>> 15), state | 1);

    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const pick = (pen: Pen, items: readonly string[]) =>
  items[Math.floor(pen.next() * items.length)] ?? '';

const sentence = (pen: Pen) => {
  const { subjects, verbs, objects, tails } = pen.scenario;

  return `${pick(pen, subjects)} ${pick(pen, verbs)} ${pick(pen, objects)}${pick(pen, tails)}.`;
};

const fill = (source: () => string, length: number, separator = ' ') => {
  let text = '';

  while (text.length < length) text += (text ? separator : '') + source();

  text = text.slice(0, length);

  return text.endsWith(' ') ? `${text.slice(0, -1)}.` : text;
};

const widths = (total: number, parts: number) =>
  Array.from(
    { length: parts },
    (_, index) => Math.floor(total / parts) + (index < total % parts ? 1 : 0),
  );

const prose = (pen: Pen, length: number, spans: number) => {
  const named = Array.from({ length: spans }, () => `\`${pick(pen, pen.scenario.identifiers)}\``);
  const cost = (codes: string[]) => codes.reduce((sum, code) => sum + code.length + 1, 0);
  const codes = cost(named) <= length ? named : named.map(() => '`x`');
  const words = fill(() => sentence(pen), Math.max(length - cost(codes), 0)).split(' ');

  codes.forEach((code, index) => {
    words.splice(Math.round(((index + 1) * words.length) / (codes.length + 1)), 0, code);
  });

  return words.join(' ');
};

const linesOf = (pen: Pen, source: readonly string[], [lines, length]: Plain, lead = '') =>
  widths(length, lines).map((width, index) => {
    const line = fill(() => pick(pen, source), width);

    return index === 0 && lead.length <= width ? (lead + ' ' + line).slice(0, width) : line;
  });

const table = (pen: Pen, rows: number, columns: number, length: number) => {
  const separators = rows > 1 ? 1 : 0;
  const spaced = length - rows * (3 * columns + 1) - separators * 3 * columns;
  const compact = length - rows * (columns + 1) - separators * columns;
  const room = spaced >= 0 ? spaced : Math.max(compact, 0);

  const join =
    spaced >= 0
      ? (cells: string[]) => `| ${cells.join(' | ')} |`
      : (cells: string[]) => `|${cells.join('|')}|`;

  const cells = widths(room, (rows - separators) * columns).map((width) =>
    fill(() => pick(pen, pen.scenario.cells), width),
  );

  return Array.from({ length: rows }, (_, row) => {
    if (separators && row === 1) {
      return join(Array.from({ length: columns }, () => (spaced >= 0 ? '---' : '-')));
    }

    const at = (row - (separators && row > 1 ? 1 : 0)) * columns;

    return join(cells.slice(at, at + columns));
  }).join('\n');
};

const block = (pen: Pen, shape: Markdown[number]) => {
  switch (shape[0]) {
    case 'p':
      return prose(pen, shape[1], shape[2]);
    case 'h':
      return `${'#'.repeat(shape[1])} ${prose(pen, shape[2], shape[3])}`;
    case 'li':
      return `${'  '.repeat(shape[1] - 1)}- ${prose(pen, shape[2], shape[3])}`;
    case 'code':
      return ['```', ...linesOf(pen, pen.scenario.code, [shape[1], shape[2]]), '```'].join('\n');
    case 'table':
      return table(pen, shape[1], shape[2], shape[3]);
  }
};

const markdown = (pen: Pen, blocks: Markdown) =>
  blocks
    .map((shape, index) => {
      const listed = shape[0] === 'li' && blocks[index - 1]?.[0] === 'li';

      return (index && !listed ? '\n' : '') + block(pen, shape);
    })
    .join('\n');

const plain = (pen: Pen, shape: Plain, lead?: string) =>
  linesOf(pen, pen.scenario.output, shape, lead).join('\n');

const patch = (pen: Pen, [lines, length]: Plain) => {
  const file = pick(pen, pen.scenario.files);

  return widths(length, lines)
    .map((width, index) => {
      const start =
        [`--- a/${file}`, `+++ b/${file}`, '@@ -1,4 +1,4 @@'][index] ?? ['+', ' ', '-'][index % 3];

      return `${start} ${fill(() => pick(pen, pen.scenario.code), width)}`.slice(0, width);
    })
    .join('\n');
};

type Arguments = ToolCall['arguments'];

const ARGUMENTS: Record<string, (text: string, file: string) => Arguments> = {
  bash: (command) => ({ command }),
  read: (path) => ({ path }),
  write: (content, path) => ({ path, content }),
  edit: (newText, path) => ({ path, edits: [{ oldText: 'TODO', newText }] }),
  codemode: (code) => ({ code }),
  grep: (pattern, path) => ({ pattern, path }),
  web_fetch: (url) => ({ url }),
  web_search: (query) => ({ query }),
  ask: (question) => ({ question }),
  create_artifact: (content, title) => ({ title, kind: 'markdown', content }),
};

const argumentSource = (pen: Pen, tool: string) => {
  const { commands, code, files, site } = pen.scenario;

  if (tool === 'bash') return { source: () => pick(pen, commands), separator: ' && ' };

  if (tool === 'write' || tool === 'codemode') {
    return { source: () => pick(pen, code), separator: '\n' };
  }

  if (tool === 'read' || tool === 'grep') return { source: () => pick(pen, files), separator: ' ' };

  if (tool === 'web_fetch') return { source: () => site + pick(pen, files), separator: '/' };

  return { source: () => sentence(pen), separator: ' ' };
};

const callArguments = (pen: Pen, tool: string, length: number): Arguments => {
  if (length <= 2) return {};

  const build = ARGUMENTS[tool] ?? ((note: string): Arguments => ({ note }));

  const named =
    tool === 'create_artifact' ? pick(pen, pen.scenario.artifacts) : pick(pen, pen.scenario.files);

  const measure = (text: string) => JSON.stringify(build(text, named)).length;

  if (measure('') > length) {
    return { note: 'x'.repeat(Math.max(length - JSON.stringify({ note: '' }).length, 0)) };
  }

  const { source, separator } = argumentSource(pen, tool);
  let text = fill(source, Math.max(length - measure(''), 0), separator);

  while (text && measure(text) > length) {
    text = text.slice(0, text.length - (measure(text) - length));
  }

  return build(text + 'x'.repeat(Math.max(length - measure(text), 0)), named);
};

// oxlint-disable-next-line visor/comments -- PNG ancillary chunks
// A PNG chunk type starting with a lowercase letter is ancillary, so decoders skip the padding,
// which brings each picture to the bytes the recorded one had.
const picture = (pen: Pen, [width, height, bytes]: Picture, index: number) => {
  const drawn = (mark: number) =>
    mascotPng({
      width,
      height,
      mark,
      background: pen.scenario.colors[index % pen.scenario.colors.length],
    });

  const marked = drawn(Math.max(Math.min(width, height, 48 + (index % 9) * 8), 1));
  const png = marked.length + 12 > bytes ? drawn(1) : marked;

  const padding = bytes - png.length - 12;
  const end = png.length - 12;

  return (
    padding < 0
      ? Buffer.from(png)
      : Buffer.concat([
          png.subarray(0, end),
          pngChunk('paDd', new Uint8Array(padding)),
          png.subarray(end),
        ])
  ).toString('base64');
};

type Chat = { pen: Pen; pending: { id: string; tool: string }[]; pictures: number };

const image = (chat: Chat, shape: Picture) => ({
  type: 'image' as const,
  data: picture(chat.pen, shape, chat.pictures++),
  mimeType: 'image/png',
});

const toolName = (chat: Chat, tool: string) =>
  tool === 'other' ? chat.pen.scenario.otherTool : tool;

const assistant = (
  chat: Chat,
  shape: Extract<EntryShape, { kind: 'assistant' }>,
  at: number,
  index: number,
) => {
  chat.pending.splice(0);

  return fauxAssistantMessage(
    shape.blocks.map((part, position) => {
      if ('thinking' in part) return fauxThinking(fill(() => sentence(chat.pen), part.thinking));

      if ('text' in part) return fauxText(markdown(chat.pen, part.text));

      const id = `shaped-${index}-${position}`;

      chat.pending.push({ id, tool: part.call });

      return fauxToolCall(
        toolName(chat, part.call),
        callArguments(chat.pen, part.call, part.arguments),
        { id },
      );
    }),
    {
      stopReason: shape.stop,
      timestamp: at,
      ...(shape.stop === 'error' ? { errorMessage: 'The model stopped partway.' } : {}),
    },
  );
};

const toolResult = (
  chat: Chat,
  shape: Extract<EntryShape, { kind: 'result' }>,
  at: number,
  index: number,
) => {
  const call = chat.pending.findIndex(({ tool }) => tool === shape.tool);
  const [{ id } = { id: `shaped-${index}` }] = call === -1 ? [] : chat.pending.splice(call, 1);

  const saved =
    shape.tool === 'create_artifact' && !shape.error
      ? savedArtifactSentence({
          title: pick(chat.pen, chat.pen.scenario.artifacts),
          id: `plan-${index}`,
          versions: [1],
        })
      : undefined;

  const message = result(
    id,
    toolName(chat, shape.tool),
    shape.blocks.map((part, position) =>
      'text' in part
        ? {
            type: 'text' as const,
            text: plain(chat.pen, part.text, position === 0 ? saved : undefined),
          }
        : image(chat, part.picture),
    ),
    at,
    shape.patch ? { patch: patch(chat.pen, shape.patch), firstChangedLine: 1 } : undefined,
  );

  return shape.error ? { ...message, isError: true } : message;
};

const user = (
  chat: Chat,
  shape: Extract<EntryShape, { kind: 'user' }>,
  at: number,
): DemoMessage => {
  const [only] = shape.blocks;

  if (shape.blocks.length === 1 && only && 'text' in only) {
    return { role: 'user', content: markdown(chat.pen, only.text), timestamp: at };
  }

  return {
    role: 'user',
    content: shape.blocks.map((part) =>
      'text' in part
        ? { type: 'text' as const, text: markdown(chat.pen, part.text) }
        : image(chat, part.picture),
    ),
    timestamp: at,
  };
};

const entry = (chat: Chat, shape: EntryShape, at: number, index: number): EntryDraft => {
  if (shape.kind === 'compaction') {
    return {
      kind: CompactionEntry.kind,
      data: { reason: 'threshold' },
      model: [{ role: 'user', content: chat.pen.scenario.end, timestamp: at }],
    };
  }

  if (shape.kind === 'report') {
    return {
      kind: AGENT_REPORT_ENTRY,
      data: { agent: `helper-${index}`, name: pick(chat.pen, chat.pen.scenario.helpers) },
      model: [{ role: 'user', content: markdown(chat.pen, shape.text), timestamp: at }],
    };
  }

  const message =
    shape.kind === 'user'
      ? user(chat, shape, at)
      : shape.kind === 'assistant'
        ? assistant(chat, shape, at, index)
        : toolResult(chat, shape, at, index);

  return { kind: 'demo.turn', model: [message] };
};

export const generateChat = (shape: ChatShape, scenario: Scenario, started: number) => {
  const chat: Chat = { pen: { scenario, next: seeded(scenario.seed) }, pending: [], pictures: 0 };

  return shape.entries.map((item, index) => entry(chat, item, started + index * 15_000, index));
};
