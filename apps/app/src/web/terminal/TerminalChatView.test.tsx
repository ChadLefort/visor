/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { TERMINAL_CHAT_EVENTS, type TerminalChatSnapshot } from '@visor/shared/terminal-chat';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { terminalChatStatusKey } from './useTerminalChat';

mock.module('./TerminalView', () => ({
  TerminalView: ({ id }: { id: string }) => (
    <div className="terminal-view" data-terminal-stub={id}>
      Terminal emulator
    </div>
  ),
}));

const { TerminalPanel } = await import('./TerminalPanel');

class FakeEventSource extends EventTarget {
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

const latestStream = () => FakeEventSource.instances.at(-1);

const claudeSnapshot = (overrides: Partial<TerminalChatSnapshot> = {}): TerminalChatSnapshot => ({
  harness: 'claude',
  mark: 'claude-code',
  name: 'Claude Code',
  interrupt: 'escape',
  status: 'idle',
  sessionId: 'sess-1',
  model: 'claude-sonnet-4-6',
  messages: [
    { id: 'u1', role: 'user', text: 'Check the build' },
    { id: 'a1', role: 'assistant', text: 'Running tests now.' },
  ],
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
    { id: 'sess-1', title: 'Build check', updatedAt: '2026-11-26T08:00:00Z', active: true },
  ],
  state: 'ready',
  revision: 1,
  ...overrides,
});

const jsonResponse = (data: unknown) =>
  new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

test('hides the harness toggle button for a plain shell', async () => {
  await renderWebComponent(
    <TerminalPanel
      id="home"
      folder="/workspace"
      full={false}
      onFullChange={() => {}}
      onClose={() => {}}
    />,
    {
      handleRequest: (request) => {
        if (new URL(request.url).pathname === '/api/terminals/home/chat/status')
          return jsonResponse({ harness: null });
      },
    },
  );

  await waitFor(() => expect(screen.getByText('Terminal emulator')).toBeTruthy());
  expect(screen.queryByRole('button', { name: /chat view/i })).toBeNull();
  expect(FakeEventSource.instances).toHaveLength(0);
});

test('toggles into chat view, streams messages and tools, sends prompts and Stop, and switches back', async () => {
  const inputs: string[] = [];

  let statusPayload: Record<string, unknown> = {
    harness: 'claude',
    mark: 'claude-code',
    name: 'Claude Code',
    interrupt: 'escape',
  };

  const view = await renderWebComponent(
    <TerminalPanel
      id="home"
      folder="/workspace"
      full={false}
      onFullChange={() => {}}
      onClose={() => {}}
    />,
    {
      handleRequest: async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/chat/status') return jsonResponse(statusPayload);

        if (url.pathname === '/api/terminals/home/input' && request.method === 'POST') {
          const body = (await request.json()) as { data: string };

          inputs.push(body.data);

          return jsonResponse({ ok: true });
        }
      },
    },
  );

  const toggle = await screen.findByRole('button', { name: 'Open Claude Code chat view' });

  fireEvent.click(toggle);

  await waitFor(() => expect(latestStream()?.url).toBe('/api/terminals/home/chat/events'));
  expect(screen.getByText('Waiting for Claude Code...')).toBeTruthy();

  // The terminal view stays mounted underneath so toggling back loses nothing.
  expect(document.querySelector('[data-terminal-stub="home"]')).not.toBeNull();

  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ hasEarlier: true, revision: 1 }));
  });

  await screen.findByText('Running tests now.');
  expect(screen.getByText('Check the build')).toBeTruthy();
  expect(screen.getByText('claude-sonnet-4-6')).toBeTruthy();
  expect(screen.getByText('package.json')).toBeTruthy();
  expect(screen.queryByText('Visor')).toBeNull();

  // Clicking Load earlier reconnects with a larger limit.
  fireEvent.click(screen.getByRole('button', { name: 'Load earlier' }));
  await waitFor(() =>
    expect(latestStream()?.url).toBe('/api/terminals/home/chat/events?limit=120'),
  );

  // Send a prompt via the composer (bracketed paste + delayed Return).
  const composer = screen.getByRole('textbox', { name: 'Message Claude Code' });

  fireEvent.change(composer, { target: { value: 'Fix the failing test' } });
  fireEvent.keyDown(composer, { key: 'Enter' });

  await waitFor(() => expect(inputs).toEqual(['\x1b[200~Fix the failing test\x1b[201~', '\r']));

  // Working status shows Stop button sending Escape for Claude Code.
  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ status: 'working', revision: 2 }));
  });

  const stopButton = await screen.findByRole('button', { name: 'Stop' });

  fireEvent.click(stopButton);
  await waitFor(() => expect(inputs.at(-1)).toBe('\x1b'));

  // Blocked status shows the inline notice and Switch to terminal returns cleanly.
  const openBeforeSwitch = latestStream();

  act(() => {
    openBeforeSwitch?.pushSnapshot(claudeSnapshot({ status: 'blocked', revision: 3 }));
  });

  await screen.findByText('Waiting for input in terminal');
  fireEvent.click(screen.getByRole('button', { name: 'Switch to terminal' }));

  await waitFor(() => expect(document.querySelector('[data-terminal-chat]')).toBeNull());
  expect(openBeforeSwitch?.closed).toBe(true);
  expect(screen.getByRole('button', { name: 'Open Claude Code chat view' })).toBeTruthy();

  // Reopen chat, then simulate returning to a plain shell -> chat auto-closes and toggle hides.
  fireEvent.click(screen.getByRole('button', { name: 'Open Claude Code chat view' }));
  await waitFor(() => expect(document.querySelector('[data-terminal-chat]')).not.toBeNull());

  statusPayload = { harness: null };
  await act(async () => {
    await view.queryClient.invalidateQueries({ queryKey: terminalChatStatusKey('home') });
  });

  await waitFor(() => expect(document.querySelector('[data-terminal-chat]')).toBeNull());
  expect(screen.queryByRole('button', { name: /chat view/i })).toBeNull();
});

test('sends Ctrl-C for Codex interrupts', async () => {
  const inputs: string[] = [];

  await renderWebComponent(
    <TerminalPanel
      id="home"
      folder="/workspace"
      full={false}
      onFullChange={() => {}}
      onClose={() => {}}
    />,
    {
      handleRequest: async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/chat/status')
          return jsonResponse({
            harness: 'codex',
            mark: 'openai',
            name: 'Codex',
            interrupt: 'ctrl-c',
          });

        if (url.pathname === '/api/terminals/home/input' && request.method === 'POST') {
          const body = (await request.json()) as { data: string };

          inputs.push(body.data);

          return jsonResponse({ ok: true });
        }
      },
    },
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Open Codex chat view' }));
  await waitFor(() => expect(latestStream()).toBeDefined());

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        harness: 'codex',
        mark: 'openai',
        name: 'Codex',
        interrupt: 'ctrl-c',
        status: 'working',
        revision: 1,
      }),
    );
  });

  fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(inputs).toEqual(['\x03']));
});
