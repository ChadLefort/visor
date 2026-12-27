import { queryOptions } from '@tanstack/react-query';
import { rexPaneOf } from '@visor/shared/rex/rex';
import type { TerminalChatKeyStep, TerminalChatSent } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TerminalsApp } from '~/server/terminals/route';
import { rexRoutes } from '~/web/rex/api';

const API = '/api';
const TERMINAL_COMPOSER_KEY = ['terminal-composer'] as const;
const terminal = hc<TerminalsApp>(API).terminals[':id'];

const terminalParam = (id: string) => ({ id: encodeURIComponent(id) });

export const shellRoutes = (id: string) => {
  const param = terminalParam(id);

  return {
    events: `${API}${terminal.events.$path({ param })}`,
    open: (size: { cols: number; rows: number }) => terminal.open.$post({ param, json: size }),
    input: (data: string) => terminal.input.$post({ param, json: { data } }),
    resize: (size: { cols: number; rows: number }) => terminal.resize.$post({ param, json: size }),
    close: () => terminal.close.$post({ param }),
  };
};

export type ShellRoutes = ReturnType<typeof shellRoutes>;

type ChatQuery = { sessionId?: string; agentId?: string; limit?: string };

const shellChat = (id: string) => {
  const param = terminalParam(id);

  return {
    chatEvents: (query: ChatQuery) => `${API}${terminal.chat.events.$path({ param, query })}`,
    keys: (steps: TerminalChatKeyStep[], message?: TerminalChatSent) =>
      terminal.keys.$post({ param, json: { steps, message } }),
    sendNow: () => terminal.chat['send-now'].$post({ param }),
    composer: () => terminal.composer.$get({ param }),
  };
};

// oxlint-disable-next-line visor/comments -- a chat view's terminal is a Visor shell, or a Rex pane by its pane key
const chatRoutes = (id: string) => {
  const pane = rexPaneOf(id);

  return pane ? rexRoutes(pane) : shellChat(id);
};

export const terminalComposerOptions = (id: string) =>
  queryOptions({
    queryKey: [...TERMINAL_COMPOSER_KEY, id],
    queryFn: () => call(chatRoutes(id).composer()),
    staleTime: 30_000,
  });

export type ActiveTerminalChatHarness = Exclude<TerminalChatStatus, { harness: null }>;

export type TerminalChatStreamOptions = { sessionId?: string; agentId?: string; limit?: number };

export const terminalChatEventsUrl = (id: string, options?: TerminalChatStreamOptions) =>
  chatRoutes(id).chatEvents({
    sessionId: options?.sessionId || undefined,
    agentId: options?.agentId || undefined,
    limit: options?.limit?.toString(),
  });

export const sendTerminalKeySteps = async (
  id: string,
  steps: TerminalChatKeyStep[],
  message?: TerminalChatSent,
) => {
  await call(chatRoutes(id).keys(steps, message));
};

export const sendTerminalQueuedNow = async (id: string) => {
  await call(chatRoutes(id).sendNow());
};

const promptSteps = (text: string): TerminalChatKeyStep[] => [
  { kind: 'paste', text },
  { kind: 'key', key: 'enter' },
];

export const sendTerminalPrompt = (id: string, text: string) =>
  sendTerminalKeySteps(id, promptSteps(text));

export const sendTerminalMessage = (id: string, text: string) =>
  sendTerminalKeySteps(id, promptSteps(text), { text, images: 0 });
