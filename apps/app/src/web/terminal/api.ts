import {
  modelPickerCommand,
  modelSwitchCommand,
  resumePickerCommand,
  resumeSessionCommand,
  type TerminalChatHarness,
  type TerminalChatInterrupt,
  TerminalChatInterruptSchema,
  type TerminalChatKeyStep,
} from '@visor/shared/terminal-chat';
import { ChatHarnessSchema } from '@visor/shared/terminals';
import { call, request } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { TerminalsApp } from '@/server/terminals/route';

/** A shell's routes; its id goes in the path as it is, so it's encoded first. */
export const shellRoutes = (id: string) => {
  const param = { id: encodeURIComponent(id) };
  const routes = hc<TerminalsApp>('/api').terminals[':id'];

  return {
    open: (size: { cols: number; rows: number }) => routes.open.$post({ param, json: size }),
    input: (data: string) => routes.input.$post({ param, json: { data } }),
    resize: (size: { cols: number; rows: number }) => routes.resize.$post({ param, json: size }),
    close: () => routes.close.$post({ param }),
  };
};

export type ShellRoutes = ReturnType<typeof shellRoutes>;

const TerminalChatStatusSchema = z.union([
  z.object({ harness: z.null() }),
  z.object({
    harness: ChatHarnessSchema,
    mark: z.string(),
    name: z.string(),
    interrupt: TerminalChatInterruptSchema,
  }),
]);

type TerminalChatStatus = z.infer<typeof TerminalChatStatusSchema>;

export type ActiveTerminalChatHarness = Exclude<TerminalChatStatus, { harness: null }>;

export const terminalChatStatus = (id: string) =>
  request(`/api/terminals/${encodeURIComponent(id)}/chat/status`, TerminalChatStatusSchema);

export const terminalChatEventsUrl = (
  id: string,
  options?: { sessionId?: string; limit?: number },
) => {
  const params = new URLSearchParams();

  if (options?.sessionId) params.set('sessionId', options.sessionId);

  if (options?.limit !== undefined) params.set('limit', String(options.limit));

  const query = params.toString();
  const base = `/api/terminals/${encodeURIComponent(id)}/chat/events`;

  return query ? `${base}?${query}` : base;
};

export const sendTerminalRawInput = (id: string, data: string) => call(shellRoutes(id).input(data));

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';
// Ink/Claude TUIs drop a trailing Return sent in the same paste chunk, so submit arrives after.
const STEP_DELAY_MS = 50;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const sendTerminalKeySteps = async (id: string, steps: readonly TerminalChatKeyStep[]) => {
  for (let index = 0; index < steps.length; index += 1) {
    if (index > 0) await wait(STEP_DELAY_MS);

    const step = steps[index]!;
    const data = step.kind === 'paste' ? `${PASTE_START}${step.text}${PASTE_END}` : step.data;

    await sendTerminalRawInput(id, data);
  }
};

export const sendTerminalPrompt = (id: string, text: string) =>
  sendTerminalKeySteps(id, [
    { kind: 'paste', text },
    { kind: 'raw', data: '\r' },
  ]);

export const sendTerminalModelSwitch = (
  id: string,
  harness: TerminalChatHarness | null,
  modelId: string,
) => {
  const command = modelSwitchCommand(modelId, harness);

  return command ? sendTerminalPrompt(id, command) : Promise.resolve();
};

export const sendTerminalOpenModelPicker = (id: string, harness: TerminalChatHarness | null) =>
  sendTerminalRawInput(id, `${modelPickerCommand(harness)}\r`);

export const sendTerminalResumeSession = (
  id: string,
  harness: TerminalChatHarness | null,
  sessionId: string,
) => {
  const command = resumeSessionCommand(harness, sessionId);

  return command ? sendTerminalPrompt(id, command) : Promise.resolve();
};

export const sendTerminalOpenResume = (id: string, harness: TerminalChatHarness | null = null) =>
  sendTerminalRawInput(id, `${resumePickerCommand(harness)}\r`);

export const sendTerminalInterrupt = (id: string, interrupt: TerminalChatInterrupt) =>
  sendTerminalRawInput(id, interrupt === 'escape' ? '\x1b' : '\x03');
