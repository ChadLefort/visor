import type { TerminalChatQueued, TerminalChatSent } from '@visor/shared/terminal-chat';
import type { Message } from '@visor/shared/types';

type QueuedPane = {
  listeners: Set<() => void>;
  sessionId?: string | null;
  last?: string;
  seen: Set<string>;
  prompts: TerminalChatQueued[];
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

// oxlint-disable-next-line visor/comments
// Harnesses queue what arrives mid-turn and most write nothing of it until they take it.
export const createQueuedPrompts = () => {
  const panes = new Map<string, QueuedPane>();
  let sent = 0;

  const changed = (pane: QueuedPane) => {
    for (const listener of pane.listeners) listener();
  };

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

    const prompts = landed.reduce(take, pane.prompts);

    if (prompts.length !== pane.prompts.length) {
      pane.prompts = prompts;
      changed(pane);
    }

    return pane.prompts;
  };

  return { follow, queue, observe };
};

export type QueuedPrompts = ReturnType<typeof createQueuedPrompts>;
