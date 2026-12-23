import type { TerminalChatQueued } from '@visor/shared/terminal/terminal-chat';

import { withoutLanded } from '../landed';
import { cleanUserText, extractTextBlocks } from '../normalize';
import type { TranscriptQueue } from './types';

type Entry = {
  type: string;
  timestamp?: unknown;
  operation: string;
  content: string;
  isMeta: boolean;
  isCompactSummary: boolean;
  attachment: { type: string; prompt?: unknown };
  message: { role: string; content?: unknown };
};

type Waiting = TerminalChatQueued & { raw: string; at: number };

export const HARNESS_MESSAGE =
  /^<(?:event|task-notification|agent-message|cross-session-message)\b/;

export const INTERRUPTED = '[Request interrupted by user';

const IMAGE_MARK = /\[Image #\d+\]/g;
const BASH_TAG = /<\/?bash-(?:input|stdout|stderr)>/g;

const sentOf = (raw: string) => {
  const text = cleanUserText(raw).replaceAll(BASH_TAG, ' ');

  return {
    text: text.replaceAll(IMAGE_MARK, '').trim(),
    images: text.match(IMAGE_MARK)?.length ?? 0,
  };
};

const landedText = ({ type, isMeta, isCompactSummary, attachment, message }: Entry) => {
  if (attachment.type === 'queued_command') return extractTextBlocks(attachment.prompt);

  const fromOwner = (type === 'user' || type === 'api-request-blob') && message.role === 'user';

  return fromOwner && !isMeta && !isCompactSummary ? extractTextBlocks(message.content) : '';
};

// oxlint-disable-next-line visor/comments -- how Claude Code logs its queue
/**
 * What Claude Code's own log says it still has queued. Its `dequeue` never names a message, so one
 * taken that way counts as gone once its text lands.
 */
export const claudeQueue = (entries: readonly Entry[]): TranscriptQueue => {
  const received: TranscriptQueue['received'] = [];
  let waiting: Waiting[] = [];

  const queue = ({ content: raw, timestamp }: Entry) => {
    const sent = sentOf(raw);

    if (HARNESS_MESSAGE.test(raw) || (!sent.text && !sent.images)) return;

    const at = Date.parse(String(timestamp));
    const together = received.filter(({ id }) => id.startsWith(`queued-${at}-`)).length;
    const prompt = { id: `queued-${at}-${together}`, ...sent };

    received.push(prompt);
    // oxlint-disable-next-line visor/comments -- what Claude Code's log leaves out
    // Whatever Claude Code put back in its input box went with this one, or was deleted there.
    waiting = [...waiting.filter(({ handedBack }) => !handedBack), { ...prompt, raw, at }];
  };

  const land = (entry: Entry) => {
    const text = landedText(entry);

    if (!text || text.startsWith(INTERRUPTED)) return;

    waiting = withoutLanded(
      entry.type === 'api-request-blob' ? waiting : waiting.filter(({ handedBack }) => !handedBack),
      sentOf(text),
    );
  };

  for (const entry of entries) {
    switch (entry.operation) {
      case 'enqueue':
        queue(entry);
        break;
      case 'remove': {
        const removed = waiting.findIndex(({ raw }) => raw === entry.content);

        if (removed >= 0) waiting = waiting.toSpliced(removed, 1);

        break;
      }
      case 'popAll':
        waiting = waiting.map((prompt) => ({ ...prompt, handedBack: true }));
        break;
      default:
        if (waiting.length > 0) land(entry);
    }
  }

  return {
    received,
    waiting: waiting.map(({ raw: _raw, at, ...prompt }) => ({ at, prompt })),
  };
};
