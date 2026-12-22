import { LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { looseRecord } from '../normalize';

export const ClaudeRecordFields = {
  operation: LooseTextSchema,
  reason: LooseTextSchema,
  commandUuid: LooseTextSchema,
  hash: LooseTextSchema,
  tail: z.catch(z.array(z.string()), []),
  params: looseRecord({ thinking: looseRecord({ display: LooseTextSchema }) }),
};

type Entry = z.output<z.ZodMiniObject<typeof ClaudeRecordFields>> & {
  type: string;
  timestamp?: unknown;
  uuid: string;
  content: string;
  thinkingDisplay: string;
  attachment: { source_uuid: string };
  message: { role: string; content?: unknown };
};

export const MID_TURN_START = 'The user sent a new message while you were working:\n';

const HARNESS_MESSAGE = /^<(?:event|task-notification|agent-message|cross-session-message)\b/;

const BlocksSchema = z.catch(
  z.array(
    z.looseObject({
      type: LooseTextSchema,
      id: LooseTextSchema,
      tool_use_id: LooseTextSchema,
      text: LooseTextSchema,
      thinking: LooseTextSchema,
    }),
  ),
  [],
);

type Block = z.output<typeof BlocksSchema>[number];

const blocksOf = (entry: Entry) => BlocksSchema.parse(entry.message.content);

const resultsOf = (blocks: readonly Block[]) => blocks.filter(({ type }) => type === 'tool_result');

const marksOf = (entry: Entry) =>
  blocksOf(entry)
    .map((block) => block.id || block.tool_use_id || (block.text || block.thinking).trim())
    .filter(Boolean);

// oxlint-disable-next-line visor/comments -- Claude Code records the same message as text, then as blocks
/** A message taken mid-turn, as blocks however it comes, so it keeps one id wherever it is read. */
export const messageBlocks = (content: unknown, images: readonly Block[] = []) =>
  typeof content === 'string' ? [{ type: 'text', text: content }, ...images] : content;

const isWritten = ({ type }: Entry) => type === 'assistant' || type === 'user';

const midTurnMessages = (blocks: readonly Block[]) =>
  blocks.flatMap(({ text }, index) => {
    if (!text.startsWith(MID_TURN_START)) return [];

    const rest = blocks.slice(index + 1);
    const end = rest.findIndex(({ type }) => type !== 'image');

    return [
      { text: text.slice(MID_TURN_START.length), images: end < 0 ? rest : rest.slice(0, end) },
    ];
  });

// oxlint-disable-next-line visor/comments -- what a popAll record means
/** When Claude Code last put what was queued back in its input box, if nothing has been queued since. */
export const queueHandedBackAt = (entries: readonly Entry[]) => {
  const last = entries.findLast(
    ({ operation, content }) =>
      operation === 'popAll' ||
      (operation === 'enqueue' && content !== '' && !HARNESS_MESSAGE.test(content)),
  );

  return last?.operation === 'popAll' ? String(last.timestamp) : undefined;
};

const isFromClaude = ({ message }: Entry) => message.role === 'assistant';

const sentContent = (entry: Entry, answered: ReadonlySet<string>) =>
  isFromClaude(entry)
    ? blocksOf(entry).filter(({ type, id }) => type !== 'tool_use' || answered.has(id))
    : resultsOf(blocksOf(entry));

const queueStandIns = <T extends Entry>(shown: T[]) => {
  const taken = new Map<string, T>();

  const place = (id: string, entry: T) => {
    const standIn = taken.get(id);

    if (standIn) shown.splice(shown.lastIndexOf(standIn), 1);

    taken.delete(id);
    shown.push(entry);
  };

  return {
    place,
    take: (entry: T) => {
      const standIn = {
        ...entry,
        type: 'user',
        uuid: entry.commandUuid,
        message: { ...entry.message, content: messageBlocks(entry.content) },
      };

      taken.set(standIn.uuid, standIn);
      shown.push(standIn);
    },
    placeSent: (entry: T) => {
      for (const { text, images } of midTurnMessages(blocksOf(entry))) {
        const [id, standIn] = [...taken].find(([, { content }]) => text.startsWith(content)) ?? [];

        if (!id || !standIn) continue;

        place(id, {
          ...standIn,
          message: { ...standIn.message, content: messageBlocks(standIn.content, images) },
        });
      }
    },
  };
};

// oxlint-disable-next-line visor/comments -- how Claude Code writes its log
// After some compactions Claude Code writes none of a turn's entries until the turn ends, which can be
// hours. What it takes from its queue and what it sends the API it still records as they happen, so
// those stand in until the entries come. A request sent afresh repeats messages already written.
export const withUnwrittenTurn = <T extends Entry>(entries: readonly T[]): T[] => {
  const written = new Set(entries.filter(isWritten).flatMap(marksOf));
  const lastWritten = entries.findLastIndex(isWritten);
  const sent = new Map<string, T>();
  const shown: T[] = [];
  const queue = queueStandIns(shown);

  const placeRequest = (request: T) => {
    const messages = request.tail.flatMap((hash) => sent.get(hash) ?? []);
    const known = messages.findLastIndex((entry) => marksOf(entry).some((m) => written.has(m)));
    const fresh = messages.slice(known + 1);
    const answered = new Set(fresh.flatMap(blocksOf).map(({ tool_use_id: id }) => id));

    for (const entry of fresh) {
      const content = sentContent(entry, answered);

      for (const mark of marksOf(entry)) written.add(mark);

      if (content.length > 0) {
        shown.push({
          ...entry,
          type: isFromClaude(entry) ? 'assistant' : 'user',
          uuid: entry.hash,
          thinkingDisplay: request.params.thinking.display,
          message: { ...entry.message, content },
        });
      }

      if (!isFromClaude(entry)) queue.placeSent(entry);
    }
  };

  entries.forEach((entry, index) => {
    if (entry.type === 'api-request-blob') {
      sent.set(entry.hash, entry);
    } else if (entry.type === 'api-request') {
      if (index > lastWritten) placeRequest(entry);
    } else if (entry.reason === 'absorbed_mid_turn' && !HARNESS_MESSAGE.test(entry.content)) {
      queue.take(entry);
    } else {
      const id = entry.attachment.source_uuid;

      queue.place(id, id ? { ...entry, uuid: id } : entry);
    }
  });

  return shown;
};
