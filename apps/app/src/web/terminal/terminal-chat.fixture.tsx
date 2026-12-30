import { afterEach, beforeEach, expect, mock } from 'bun:test';

import { fireEvent, screen, waitFor } from '@testing-library/react';
import {
  TERMINAL_CHAT_EVENTS,
  TerminalChatKeyStepsSchema,
} from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';
import { testQueryClient } from '@visor/testing/render.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { terminalHarnessKey } from './harnesses';

await mock.module('./TerminalView', () => ({
  TerminalView: () => <div className="terminal-view">Terminal emulator</div>,
}));

export const { TerminalPanel } = await import('./TerminalPanel');

export const shellRuns = (status: TerminalChatStatus, client = testQueryClient()) => {
  client.setQueryData(terminalHarnessKey('home'), { terminalId: 'home', status });

  return client;
};

export const claudeHarness: TerminalChatStatus = {
  harness: 'claude',
  mark: 'claude-code',
  name: 'Claude Code',
  interrupt: 'escape',
};

export class FakeEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readyState = FakeEventSource.OPEN;
  closed = false;

  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
    queueMicrotask(() => {
      if (!this.closed) this.dispatchEvent(new Event('open'));
    });
  }

  pushSnapshot(snapshot: TerminalChatSnapshot) {
    if (this.closed) return;

    this.dispatchEvent(
      new MessageEvent(TERMINAL_CHAT_EVENTS.snapshot, { data: JSON.stringify(snapshot) }),
    );
  }

  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
}

let savedEventSource: unknown;

beforeEach(() => {
  FakeEventSource.instances = [];
  savedEventSource = Reflect.get(globalThis, 'EventSource');
  Reflect.set(globalThis, 'EventSource', FakeEventSource);
});

afterEach(() => {
  for (const instance of FakeEventSource.instances) instance.close();

  FakeEventSource.instances = [];

  if (savedEventSource === undefined) Reflect.deleteProperty(globalThis, 'EventSource');
  else Reflect.set(globalThis, 'EventSource', savedEventSource);
});

export const latestStream = (): FakeEventSource | undefined => FakeEventSource.instances.at(-1);

export const claudeSnapshot = (
  overrides: Partial<TerminalChatSnapshot> = {},
): TerminalChatSnapshot => ({
  harness: 'claude',
  mark: 'claude-code',
  name: 'Claude Code',
  interrupt: 'escape',
  sessionId: 'sess-1',
  agentId: null,
  agents: [],
  model: 'claude-sonnet-4-6',
  messages: [
    { id: 'u1', role: 'user', text: 'Check the build' },
    { id: 'a1', role: 'assistant', text: 'Running tests now.' },
  ],
  queued: [],
  tools: [
    {
      id: 'tool-1',
      name: 'read',
      arguments: '{"path":"package.json"}',
      output: '{"name":"visor"}',
    },
  ],
  hasEarlier: false,
  candidates: [
    { id: 'sess-1', title: 'Build check', label: 'Build check', updatedAt: '2026-11-26T08:00:00Z' },
  ],
  state: 'ready',
  revision: 1,
  ...overrides,
});

export const reply = (id: string, text: string) => ({ id, role: 'assistant' as const, text });

export const jsonResponse = (data: unknown) =>
  new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

export const recordKeys = async (request: Request, inputs: string[], sent: string[] = []) => {
  const { steps, message } = TerminalChatKeyStepsSchema.parse(await request.json());

  for (const step of steps) inputs.push(step.kind === 'paste' ? `paste:${step.text}` : step.key);

  if (message) sent.push(message.text);

  return jsonResponse({ ok: true });
};

export const openTerminalChat = async (harness = claudeHarness) => {
  const inputs: string[] = [];

  await renderWebComponent(
    <TerminalPanel
      id="home"
      directory="/workspace"
      full={false}
      onFullChange={() => {}}
      onClose={() => {}}
    />,
    {
      queryClient: shellRuns(harness),
      handleRequest: async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/keys' && request.method === 'POST') {
          return recordKeys(request, inputs);
        }
      },
    },
  );

  fireEvent.click(await screen.findByRole('button', { name: `Open ${harness.name} chat view` }));
  await waitFor(() => expect(latestStream()).toBeDefined());

  return inputs;
};
