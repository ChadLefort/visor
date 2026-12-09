import { queryOptions } from '@tanstack/react-query';
import type { TerminalChatKeyStep, TerminalChatSent } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TerminalsApp } from '~/server/terminals/route';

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
    keys: (steps: TerminalChatKeyStep[], message?: TerminalChatSent) =>
      terminal.keys.$post({ param, json: { steps, message } }),
    resize: (size: { cols: number; rows: number }) => terminal.resize.$post({ param, json: size }),
    close: () => terminal.close.$post({ param }),
    composer: () => terminal.composer.$get({ param }),
    sendNow: () => terminal.chat['send-now'].$post({ param }),
  };
};

export type ShellRoutes = ReturnType<typeof shellRoutes>;

export const terminalComposerOptions = (id: string) =>
  queryOptions({
    queryKey: [...TERMINAL_COMPOSER_KEY, id],
    queryFn: () => call(shellRoutes(id).composer()),
    staleTime: 30_000,
  });

export type ActiveTerminalChatHarness = Exclude<TerminalChatStatus, { harness: null }>;

export type TerminalChatStreamOptions = { sessionId?: string; agentId?: string; limit?: number };

export const terminalChatEventsUrl = (id: string, options?: TerminalChatStreamOptions) =>
  `${API}${terminal.chat.events.$path({
    param: terminalParam(id),
    query: {
      sessionId: options?.sessionId || undefined,
      agentId: options?.agentId || undefined,
      limit: options?.limit?.toString(),
    },
  })}`;

export const sendTerminalKeySteps = async (
  id: string,
  steps: TerminalChatKeyStep[],
  message?: TerminalChatSent,
) => {
  await call(shellRoutes(id).keys(steps, message));
};

export const sendTerminalQueuedNow = async (id: string) => {
  await call(shellRoutes(id).sendNow());
};

const promptSteps = (text: string): TerminalChatKeyStep[] => [
  { kind: 'paste', text },
  { kind: 'key', key: 'enter' },
];

export const sendTerminalPrompt = (id: string, text: string) =>
  sendTerminalKeySteps(id, promptSteps(text));

export const sendTerminalMessage = (id: string, text: string) =>
  sendTerminalKeySteps(id, promptSteps(text), { text, images: 0 });
