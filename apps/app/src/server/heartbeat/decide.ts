import type { Signal } from './signals';

const MINUTE = 60_000;

type Memory = { seen: string[]; held: Signal[]; lastSentAt?: number };

type Check = {
  now: number;
  quietMinutes: number;
  /** Id prefixes of sources that couldn't be read, whose news stands as it was. */
  unread: string[];
  force?: boolean;
};

/**
 * What to do with this check's news. Only what's new since the last check, or still held from
 * before, counts; held news that's no longer true is dropped. Between messages the heartbeat waits
 * out the quiet stretch, unless something urgent can't, or the check was asked for.
 */
export const decide = (
  signals: Signal[],
  memory: Memory,
  { now, quietMinutes, unread, force }: Check,
) => {
  // A source that failed this time keeps what it had, so its news isn't new again next time.
  const stands = (id: string) => unread.some((prefix) => id.startsWith(prefix));
  const current = new Set([...signals.map((signal) => signal.id), ...memory.seen.filter(stands)]);
  const seen = new Set(memory.seen);
  const held = memory.held.filter((signal) => current.has(signal.id) || stands(signal.id));
  const holding = new Set(held.map((signal) => signal.id));
  const fresh = signals.filter((signal) => !seen.has(signal.id) && !holding.has(signal.id));
  const news = [...held, ...fresh];
  const remember = { seen: [...current] };

  if (!news.length) return { action: 'nothing' as const, ...remember, held: [] };

  const resting =
    memory.lastSentAt !== undefined && now - memory.lastSentAt < quietMinutes * MINUTE;

  if (resting && !force && !news.some((signal) => signal.urgent))
    return { action: 'hold' as const, ...remember, held: news };

  return { action: 'ask' as const, ...remember, held: [], news };
};

/** The model's way of saying nothing here is worth a message. */
const QUIET = 'QUIET';

export const isQuiet = (reply: string) => /^\W*quiet\W*$/i.test(reply.trim());

/** What the heartbeat asks the day's chat each time it has news. */
export const checkPrompt = (news: Signal[], instructions: string) =>
  [
    'Heartbeat check. Since the last check:',
    news.map((signal) => `- ${signal.text}`).join('\n'),
    instructions && `My notes on what's worth a message (HEARTBEAT.md):\n\n${instructions}`,
    `Decide whether any of this is worth messaging me about right now. If it is, reply with only the message: a line or three, plain words, no greeting, most important first. If none of it is, reply with exactly ${QUIET}.`,
  ]
    .filter(Boolean)
    .join('\n\n');

/** The first check of the day starts its chat, which says what it's for. */
export const dayIntro = (prompt: string) =>
  [
    'This is today’s heartbeat chat. A few times an hour Visor checks my tickets, pull requests and calendar, and posts what changed here. Your reply goes to me as a message, so keep it short.',
    'When I tell you what I want more or less of, save it with the memory tool so later checks follow it.',
    prompt,
  ].join('\n\n');
