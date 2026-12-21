import { CompactionEntry } from '@earendil-works/pi-durable';
import type { EntryDraft } from '@earendil-works/pi-durable';
import { TOOL_CATALOG } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { TICKET_CONTEXT_ENTRY } from '~/server/chats/links';
import { SHELL_CONTEXT_ENTRY } from '~/server/conversation-shell/documents';
import { readImageDimensions } from '~/server/images/dimensions';
import { userText } from '~/server/workflow/documents';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

const count = z.int().check(z.gte(0));

const TOOL_CLASSES = new Set([...Object.keys(TOOL_CATALOG), 'other']);

const ToolClassSchema = z.string().check(z.refine((name) => TOOL_CLASSES.has(name)));

const toolClass = (name: string) => (Object.hasOwn(TOOL_CATALOG, name) ? name : 'other');

// oxlint-disable-next-line visor/comments -- the committed shape files' format
// The shape files are tuples: a text's blocks are `p` length and inline code spans, `h` level,
// length and spans, `li` depth, length and spans, `code` lines and length, and `table` rows,
// columns and length, leaving out markers, indents and line breaks between a block's lines. A
// picture is width, height and bytes, and plain output is lines and length.
const MarkdownSchema = z.array(
  z.union([
    z.tuple([z.literal('p'), count, count]),
    z.tuple([z.literal('h'), count, count, count]),
    z.tuple([z.literal('li'), count, count, count]),
    z.tuple([z.literal('code'), count, count]),
    z.tuple([z.literal('table'), count, count, count]),
  ]),
);

export type Markdown = z.infer<typeof MarkdownSchema>;

const PictureSchema = z.tuple([count, count, count]);

export type Picture = z.infer<typeof PictureSchema>;

const PlainSchema = z.tuple([count, count]);

export type Plain = z.infer<typeof PlainSchema>;

const STOP_REASONS = [
  'pending',
  'stop',
  'length',
  'toolUse',
  'error',
  'aborted',
  'deferred',
] as const;

const EntryShapeSchema = z.union([
  z.strictObject({
    kind: z.literal('user'),
    blocks: z.array(
      z.union([
        z.strictObject({ text: MarkdownSchema }),
        z.strictObject({ picture: PictureSchema }),
      ]),
    ),
  }),
  z.strictObject({
    kind: z.literal('assistant'),
    stop: z.enum(STOP_REASONS),
    blocks: z.array(
      z.union([
        z.strictObject({ thinking: count }),
        z.strictObject({ text: MarkdownSchema }),
        z.strictObject({ call: ToolClassSchema, arguments: count }),
      ]),
    ),
  }),
  z.strictObject({
    kind: z.literal('result'),
    tool: ToolClassSchema,
    error: z.optional(z.literal(true)),
    patch: z.optional(PlainSchema),
    blocks: z.array(
      z.union([z.strictObject({ text: PlainSchema }), z.strictObject({ picture: PictureSchema })]),
    ),
  }),
  z.strictObject({ kind: z.literal('report'), text: MarkdownSchema }),
  z.strictObject({ kind: z.literal('compaction') }),
]);

export type EntryShape = z.infer<typeof EntryShapeSchema>;

export const ChatShapeSchema = z.strictObject({ entries: z.array(EntryShapeSchema) });

export type ChatShape = z.infer<typeof ChatShapeSchema>;

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6}) (.*)$/;
const ITEM = /^(\s*)(?:[-*+]|\d+[.)]) (.*)$/;
const TABLE = /^\s*\|/;

const spans = (text: string) => text.match(/`[^`\n]+`/g)?.length ?? 0;

type Line = 'blank' | 'heading' | 'table' | 'item' | 'paragraph';

const lineKind = (line: string): Line => {
  if (!line.trim()) return 'blank';

  if (HEADING.test(line)) return 'heading';

  if (TABLE.test(line)) return 'table';

  return ITEM.test(line) ? 'item' : 'paragraph';
};

const continues = (
  block: Markdown[number] | undefined,
  line: string,
  kind: Line,
  previous: Line,
) => {
  if (block?.[0] === 'table' && kind === 'table' && previous === 'table') {
    block[1] += 1;
    block[3] += line.length;

    return true;
  }

  if (kind !== 'paragraph' || (previous !== 'paragraph' && previous !== 'item')) return false;

  if (block?.[0] === 'p') {
    block[1] += line.length + 1;
    block[2] += spans(line);

    return true;
  }

  if (block?.[0] === 'li') {
    block[2] += line.length + 1;
    block[3] += spans(line);

    return true;
  }

  return false;
};

const startBlock = (line: string, kind: Line): Markdown[number] => {
  const [, marks = '', heading = ''] = HEADING.exec(line) ?? [];
  const [, indent = '', item = ''] = ITEM.exec(line) ?? [];

  if (kind === 'heading') return ['h', marks.length, heading.length, spans(heading)];

  if (kind === 'table') return ['table', 1, Math.max(line.split('|').length - 2, 1), line.length];

  if (kind === 'item') return ['li', Math.floor(indent.length / 2) + 1, item.length, spans(item)];

  return ['p', line.length, spans(line)];
};

const markdownShape = (text: string): Markdown => {
  const blocks: Markdown = [];
  let fenced = false;
  let previous: Line = 'blank';

  for (const line of text.split('\n')) {
    const last = blocks.at(-1);

    if (FENCE.test(line)) {
      if (!fenced) blocks.push(['code', 0, 0]);

      fenced = !fenced;
      previous = 'blank';
    } else if (fenced && last?.[0] === 'code') {
      last[1] += 1;
      last[2] += line.length;
    } else {
      const kind = lineKind(line);

      if (kind !== 'blank' && !continues(last, line, kind, previous)) {
        blocks.push(startBlock(line, kind));
      }

      previous = kind;
    }
  }

  return blocks;
};

const plainShape = (text: string): Plain => {
  const lines = text.split('\n').length;

  return [lines, text.length - lines + 1];
};

const pictureShape = (data: string): Picture => {
  const { width = 0, height = 0 } = readImageDimensions(data) ?? {};

  return [width, height, Buffer.from(data, 'base64').length];
};

const PatchSchema = z.object({ patch: z.string() });

type ModelMessage = NonNullable<EntryDraft['model']>[number];

const messageShape = (entry: EntryDraft, message: ModelMessage): EntryShape[] => {
  if (message.role === 'system') return [];

  if (message.role === 'assistant') {
    return [
      {
        kind: 'assistant',
        stop: message.stopReason,
        blocks: message.content.map((block) => {
          if (block.type === 'text') return { text: markdownShape(block.text) };

          if (block.type === 'thinking') return { thinking: block.thinking.length };

          return { call: toolClass(block.name), arguments: JSON.stringify(block.arguments).length };
        }),
      },
    ];
  }

  if (message.role === 'toolResult') {
    const patch = PatchSchema.safeParse(message.details);

    return [
      {
        kind: 'result',
        tool: toolClass(message.toolName),
        ...(message.isError ? { error: true as const } : {}),
        ...(patch.success ? { patch: plainShape(patch.data.patch) } : {}),
        blocks: message.content.map((block) =>
          block.type === 'text'
            ? { text: plainShape(block.text) }
            : { picture: pictureShape(block.data) },
        ),
      },
    ];
  }

  if (entry.kind === AGENT_REPORT_ENTRY) {
    return [{ kind: 'report', text: markdownShape(userText(message.content)) }];
  }

  const content =
    typeof message.content === 'string'
      ? [{ type: 'text' as const, text: message.content }]
      : message.content;

  return [
    {
      kind: 'user',
      blocks: content.map((block) =>
        block.type === 'text'
          ? { text: markdownShape(block.text) }
          : { picture: pictureShape(block.data) },
      ),
    },
  ];
};

export const chatShape = (entries: readonly EntryDraft[]): ChatShape => ({
  entries: entries.flatMap((entry) => {
    // oxlint-disable-next-line visor/comments -- the transcript shows a compaction as one line, never its summary
    // The transcript shows a compaction as one line, without its summary, and leaves context entries out.
    if (entry.kind === CompactionEntry.kind) return [{ kind: 'compaction' as const }];

    if (entry.kind === TICKET_CONTEXT_ENTRY || entry.kind === SHELL_CONTEXT_ENTRY) return [];

    return (entry.model ?? []).flatMap((message) => messageShape(entry, message));
  }),
});
