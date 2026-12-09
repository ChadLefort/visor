import type { Message } from '@visor/shared/chats/transcript';
import type { TerminalChatQueued, TerminalChatSent } from '@visor/shared/terminal/terminal-chat';

type QueuedPane = {
  listeners: Set<() => void>;
  sessionId?: string | null;
  last?: string;
  seen: Set<string>;
  prompts: TerminalChatQueued[];
  since?: number;
  sentNow?: string;
  sendingEach?: { send: () => unknown; ids: ReadonlySet<string> };
};

const flat = (text: string) => text.replaceAll(/\s+/g, ' ').trim();

const userIds = (messages: readonly Message[]) =>
  messages.filter((message) => message.role === 'user').map(({ id }) => id);

// oxlint-disable-next-line visor/comments
// Claude Code can take several queued messages in another order than they were sent.
const take = (prompts: TerminalChatQueued[], landed: Message) => {
  const text = flat(landed.text);

  const match = prompts.findIndex(
    (prompt) => flat(prompt.text) && text.includes(flat(prompt.text)),
  );

  return prompts.filter((_, index) => index !== (match === -1 ? 0 : match));
};

const takeSame = (prompts: TerminalChatQueued[], landed: Message) => {
  const match = prompts.findIndex((prompt) => flat(prompt.text) === flat(landed.text));

  return match === -1 ? prompts : prompts.toSpliced(match, 1);
};

// oxlint-disable-next-line visor/comments
// Once for the same waiting prompts: a second press before the transcript shows them taken
// reaches Codex as an Esc that interrupts the turn they started.
const sendOnce = async (pane: QueuedPane, send: () => unknown) => {
  const waiting = pane.prompts.map(({ id }) => id).join(' ');

  if (!waiting || pane.sentNow === waiting) return;

  pane.sentNow = waiting;

  try {
    await send();
  } catch (error) {
    pane.sentNow = undefined;
    throw error;
  }
};

// oxlint-disable-next-line visor/comments
// Claude Code's keys take one queued message a press, so the rest waiting then follow one by one as each lands.
const sendNext = (pane: QueuedPane) => {
  const each = pane.sendingEach;

  if (!each) return;

  if (!pane.prompts.some(({ id }) => each.ids.has(id))) {
    pane.sendingEach = undefined;

    return;
  }

  sendOnce(pane, each.send).catch(() => {
    if (pane.sendingEach === each) pane.sendingEach = undefined;
  });
};

const changed = (pane: QueuedPane) => {
  for (const listener of pane.listeners) listener();
};

const settle = (pane: QueuedPane, prompts: TerminalChatQueued[]) => {
  if (prompts.length !== pane.prompts.length) {
    pane.prompts = prompts;
    changed(pane);
    sendNext(pane);
  }

  return pane.prompts;
};

// oxlint-disable-next-line visor/comments
// Harnesses queue what arrives mid-turn and most write nothing of it until they take it.
export const createQueuedPrompts = () => {
  const panes = new Map<string, QueuedPane>();
  let sent = 0;

  const follow = (paneKey: string, onChange: () => void) => {
    const pane = panes.get(paneKey) ?? { listeners: new Set(), seen: new Set(), prompts: [] };

    panes.set(paneKey, pane);
    pane.listeners.add(onChange);

    return () => {
      pane.listeners.delete(onChange);

      if (pane.listeners.size === 0 && pane.prompts.length === 0) panes.delete(paneKey);
    };
  };

  const queue = (paneKey: string, message: TerminalChatSent) => {
    const pane = panes.get(paneKey);

    if (pane?.sessionId === undefined) return () => {};

    sent += 1;

    const prompt = { id: `queued-${sent}`, ...message };

    if (pane.prompts.length === 0) pane.since = Date.now();

    pane.prompts = [...pane.prompts, prompt];
    changed(pane);

    return () => {
      pane.prompts = pane.prompts.filter((other) => other !== prompt);
      changed(pane);
    };
  };

  const observe = (
    paneKey: string,
    sessionId: string | null,
    messages: readonly Message[],
  ): TerminalChatQueued[] => {
    const pane = panes.get(paneKey);

    if (!pane) return [];

    if (pane.sessionId !== sessionId) {
      const sentToNewSession = pane.sessionId === null;

      if (!sentToNewSession) pane.prompts = [];

      pane.seen = new Set(sentToNewSession ? [] : userIds(messages));
      pane.last = sentToNewSession ? undefined : messages.at(-1)?.id;
      pane.sessionId = sessionId;
    }

    const from = messages.findLastIndex(({ id }) => id === pane.last) + 1;

    const landed = messages
      .slice(from)
      .filter((message) => message.role === 'user' && !pane.seen.has(message.id));

    for (const id of userIds(messages)) pane.seen.add(id);

    pane.last = messages.at(-1)?.id ?? pane.last;

    return settle(pane, landed.reduce(take, pane.prompts));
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

    if (pane?.sessionId !== sessionId) return [];

    const landed = messages.filter(
      (message) => message.role === 'user' && !pane.seen.has(message.id),
    );

    for (const { id } of landed) pane.seen.add(id);

    return settle(pane, landed.reduce(takeSame, pane.prompts));
  };

  const waitingSince = (paneKey: string) => {
    const pane = panes.get(paneKey);

    return pane?.prompts.length ? pane.since : undefined;
  };

  const sendNow = async (paneKey: string, send: () => unknown, onePerPress: boolean) => {
    const pane = panes.get(paneKey);

    if (!pane) return;

    if (onePerPress) pane.sendingEach = { send, ids: new Set(pane.prompts.map(({ id }) => id)) };

    await sendOnce(pane, send);
  };

  return { follow, queue, observe, observeAgents, waitingSince, sendNow };
};

export type QueuedPrompts = ReturnType<typeof createQueuedPrompts>;
