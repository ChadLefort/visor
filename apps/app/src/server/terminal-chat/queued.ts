import type { Message } from '@visor/shared/chats/transcript';
import type { TerminalChatQueued, TerminalChatSent } from '@visor/shared/terminal/terminal-chat';

import type { TranscriptQueue } from './adapters/types';
import { sameText, withoutLanded } from './landed';

type QueuedPane = {
  listeners: Set<() => void>;
  sessionId?: string | null;
  last?: string;
  window: ReadonlySet<string>;
  seen: Set<string>;
  prompts: TerminalChatQueued[];
  logged?: TerminalChatQueued[];
  since?: number;
  sentNow?: string;
  sendingEach?: { send: () => unknown; ids: ReadonlySet<string> };
};

type Landed = TerminalChatSent & { id: string };

const LOGGED_WITHIN_MS = 10_000;

// oxlint-disable-next-line visor/comments -- what Claude Code leaves out of its log
// Claude Code answers its own commands without logging them as messages.
const COMMAND = /^[/!]/;

const fromOwner = ({ role, source }: Message) => role === 'user' && source !== 'agent';

const ownerMessages = (messages: readonly Message[]): Landed[] =>
  messages
    .filter(fromOwner)
    .map(({ id, text, images }) => ({ id, text, images: images?.length ?? 0 }));

const take = (prompts: TerminalChatQueued[], landed: Landed) => {
  const left = withoutLanded(prompts, landed);

  return left.length === prompts.length ? prompts.slice(1) : left;
};

const takeSame = (prompts: TerminalChatQueued[], landed: Landed) => {
  const match = prompts.findIndex((prompt) => sameText(prompt, landed));

  return match === -1 ? prompts : prompts.toSpliced(match, 1);
};

const changed = (pane: QueuedPane) => {
  for (const listener of pane.listeners) listener();
};

const waitingIds = ({ prompts, logged }: QueuedPane) =>
  (logged ?? prompts).filter(({ handedBack }) => !handedBack).map(({ id }) => id);

// oxlint-disable-next-line visor/comments
// Once for the same waiting prompts: a second press before the transcript shows them taken
// reaches Codex as an Esc that interrupts the turn they started.
const sendOnce = async (pane: QueuedPane, send: () => unknown) => {
  const waiting = waitingIds(pane).join(' ');

  if (!waiting || pane.sentNow === waiting) return;

  pane.sentNow = waiting;
  changed(pane);

  try {
    await send();
  } catch (error) {
    pane.sentNow = undefined;
    changed(pane);
    throw error;
  }
};

// oxlint-disable-next-line visor/comments
// Claude Code's keys take one queued message a press, so the rest waiting then follow one by one as each lands.
const sendNext = (pane: QueuedPane) => {
  const each = pane.sendingEach;

  if (!each) return;

  if (!waitingIds(pane).some((id) => each.ids.has(id))) {
    pane.sendingEach = undefined;

    return;
  }

  sendOnce(pane, each.send).catch(() => {
    if (pane.sendingEach === each) pane.sendingEach = undefined;
  });
};

const shown = ({ prompts, logged }: QueuedPane): TerminalChatQueued[] =>
  logged
    ? [...logged, ...prompts.map((prompt): TerminalChatQueued => ({ ...prompt, sending: true }))]
    : prompts;

const settle = (
  pane: QueuedPane,
  prompts: TerminalChatQueued[],
  logged?: TerminalChatQueued[],
): TerminalChatQueued[] => {
  const waited = waitingIds(pane);
  const landed = prompts.length !== pane.prompts.length;

  pane.prompts = prompts;
  pane.logged = logged;

  const waiting = new Set(waitingIds(pane));

  if (landed) changed(pane);

  if (waited.some((id) => !waiting.has(id))) sendNext(pane);

  return shown(pane);
};

const bridge = (pane: QueuedPane, prompt: TerminalChatQueued) => {
  if (pane.prompts.length === 0) pane.since = Date.now();

  pane.prompts = [...pane.prompts, prompt];
  changed(pane);

  const taken = () => !pane.prompts.includes(prompt);

  const withdraw = () => {
    if (taken()) return;

    pane.prompts = pane.prompts.filter((other) => other !== prompt);
    changed(pane);
  };

  const typed = () => {
    if (pane.logged) setTimeout(withdraw, LOGGED_WITHIN_MS).unref();
  };

  return { typed, withdraw, taken };
};

const meetSession = (
  pane: QueuedPane,
  sessionId: string | null,
  received: readonly Landed[],
  messages: readonly Message[],
) => {
  const sentToNewSession = pane.sessionId === null;

  if (!sentToNewSession) pane.prompts = [];

  pane.seen = new Set(sentToNewSession ? [] : received.map(({ id }) => id));
  pane.window = new Set();
  pane.last = sentToNewSession ? undefined : messages.at(-1)?.id;
  pane.sessionId = sessionId;
};

const observePane = (
  pane: QueuedPane,
  sessionId: string | null,
  messages: readonly Message[],
  log?: TranscriptQueue,
) => {
  const received = log?.received ?? ownerMessages(messages);

  if (pane.sessionId !== sessionId) meetSession(pane, sessionId, received, messages);

  const known = pane.last;
  const from = messages.findLastIndex(({ id }) => id === known) + 1;
  const fresh = log ? received : ownerMessages(messages.slice(from));
  const landed = fresh.filter(({ id }) => !pane.seen.has(id));
  const missed = pane.window.size > 0 && !messages.some(({ id }) => pane.window.has(id));

  for (const { id } of received) pane.seen.add(id);

  pane.last = messages.at(-1)?.id ?? pane.last;
  pane.window = new Set(messages.map(({ id }) => id));

  if (log) {
    return settle(
      pane,
      landed.reduce<TerminalChatQueued[]>(withoutLanded, pane.prompts),
      log.waiting.map(({ prompt }) => prompt),
    );
  }

  return settle(pane, missed ? [] : landed.reduce(take, pane.prompts));
};

// oxlint-disable-next-line visor/comments
// Harnesses queue what arrives mid-turn and most write nothing of it until they take it.
export const createQueuedPrompts = () => {
  const panes = new Map<string, QueuedPane>();
  let sent = 0;

  const follow = (paneKey: string, onChange: () => void) => {
    const pane = panes.get(paneKey) ?? {
      listeners: new Set(),
      window: new Set(),
      seen: new Set(),
      prompts: [],
    };

    panes.set(paneKey, pane);
    pane.listeners.add(onChange);

    return () => {
      pane.listeners.delete(onChange);

      if (pane.listeners.size === 0 && (pane.logged || pane.prompts.length === 0)) {
        panes.delete(paneKey);
      }
    };
  };

  const queue = (paneKey: string, message: TerminalChatSent) => {
    const pane = panes.get(paneKey);

    if (pane?.sessionId === undefined || (pane.logged && COMMAND.test(message.text))) {
      return { typed: () => {}, withdraw: () => {}, taken: () => false };
    }

    sent += 1;

    return bridge(pane, { id: `sent-${sent}`, ...message });
  };

  const observe = (
    paneKey: string,
    sessionId: string | null,
    messages: readonly Message[],
    log?: TranscriptQueue,
  ): TerminalChatQueued[] => {
    const pane = panes.get(paneKey);

    return pane ? observePane(pane, sessionId, messages, log) : [];
  };

  // oxlint-disable-next-line visor/comments
  // A subagent can take a message too, when the agent's own screen shows it, and its transcript
  // holds its task and others' messages besides, so only the same text counts.
  const observeAgents = (
    paneKey: string,
    sessionId: string,
    messages: readonly Message[],
  ): TerminalChatQueued[] => {
    const pane = panes.get(paneKey);

    if (pane?.sessionId !== sessionId || pane.logged) return [];

    const landed = ownerMessages(messages).filter(({ id }) => !pane.seen.has(id));

    for (const { id } of landed) pane.seen.add(id);

    return settle(pane, landed.reduce(takeSame, pane.prompts));
  };

  const waitingSince = (paneKey: string) => {
    const pane = panes.get(paneKey);

    return pane?.prompts.length && !pane.logged ? pane.since : undefined;
  };

  const sendNow = async (paneKey: string, send: () => unknown, onePerPress: boolean) => {
    const pane = panes.get(paneKey);

    if (!pane) return;

    if (onePerPress) pane.sendingEach = { send, ids: new Set(waitingIds(pane)) };

    await sendOnce(pane, send);
  };

  const canSendNow = (paneKey: string) => {
    const pane = panes.get(paneKey);
    const waiting = pane ? waitingIds(pane).join(' ') : '';

    return waiting !== '' && pane?.sentNow !== waiting;
  };

  return { follow, queue, observe, observeAgents, waitingSince, canSendNow, sendNow };
};

export type QueuedPrompts = ReturnType<typeof createQueuedPrompts>;
