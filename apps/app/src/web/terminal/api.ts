import { queryOptions } from '@tanstack/react-query';
import {
  modelPickerCommand,
  modelSwitchCommand,
  resumePickerCommand,
  resumeSessionCommand,
} from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatHarness,
  TerminalChatKeyStep,
  TerminalChatSent,
} from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TerminalsApp } from '~/server/terminals/route';

export const shellRoutes = (id: string) => {
  const param = { id: encodeURIComponent(id) };
  const routes = hc<TerminalsApp>('/api').terminals[':id'];

  return {
    open: (size: { cols: number; rows: number }) => routes.open.$post({ param, json: size }),
    input: (data: string) => routes.input.$post({ param, json: { data } }),
    keys: (steps: TerminalChatKeyStep[], message?: TerminalChatSent) =>
      routes.keys.$post({ param, json: { steps, message } }),
    resize: (size: { cols: number; rows: number }) => routes.resize.$post({ param, json: size }),
    close: () => routes.close.$post({ param }),
    composer: () => routes.composer.$get({ param }),
    sendNow: () => routes.chat['send-now'].$post({ param }),
  };
};

export type ShellRoutes = ReturnType<typeof shellRoutes>;

export const terminalComposerOptions = (id: string) =>
  queryOptions({
    queryKey: ['terminal-composer', id],
    queryFn: () => call(shellRoutes(id).composer()),
    staleTime: 30_000,
  });

export type ActiveTerminalChatHarness = Exclude<TerminalChatStatus, { harness: null }>;

export type TerminalChatStreamOptions = { sessionId?: string; agentId?: string; limit?: number };

export const terminalChatEventsUrl = (id: string, options?: TerminalChatStreamOptions) => {
  const params = new URLSearchParams();

  if (options?.sessionId) params.set('sessionId', options.sessionId);

  if (options?.agentId) params.set('agentId', options.agentId);

  if (options?.limit !== undefined) params.set('limit', String(options.limit));

  const query = params.toString();
  const base = `/api/terminals/${encodeURIComponent(id)}/chat/events`;

  return query ? `${base}?${query}` : base;
};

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

export const sendTerminalModelSwitch = (
  id: string,
  harness: TerminalChatHarness | null,
  modelId: string,
) => {
  const command = modelSwitchCommand(modelId, harness);

  return command ? sendTerminalPrompt(id, command) : Promise.resolve();
};

export const sendTerminalOpenModelPicker = (id: string, harness: TerminalChatHarness | null) =>
  sendTerminalPrompt(id, modelPickerCommand(harness));

export const sendTerminalResumeSession = (
  id: string,
  harness: TerminalChatHarness | null,
  sessionId: string,
) => {
  const command = resumeSessionCommand(harness, sessionId);

  return command ? sendTerminalPrompt(id, command) : Promise.resolve();
};

export const sendTerminalOpenResume = (id: string, harness: TerminalChatHarness | null = null) =>
  sendTerminalPrompt(id, resumePickerCommand(harness));
