/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

import { EditorView } from '@codemirror/view';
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

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        state: 'waiting',
        sessionId: null,
        messages: [],
        tools: [],
        candidates: [],
        revision: 0,
      }),
    );
  });

  await screen.findByText('New Claude Code session — send a message below to start.');

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({ state: 'waiting', sessionId: null, messages: [], tools: [], revision: 1 }),
    );
  });

  await screen.findByText(
    'New Claude Code session — send a message below, or pick an existing session.',
  );
  expect(screen.getByRole('button', { name: /Session/i })).toBeTruthy();

  // The terminal view stays mounted underneath so toggling back loses nothing.
  expect(document.querySelector('[data-terminal-stub="home"]')).not.toBeNull();

  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ hasEarlier: true, revision: 2 }));
  });

  await screen.findByText('Running tests now.');
  expect(screen.getByText('Check the build')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Model/i }).textContent).toContain('claude-sonnet-4-6');
  expect(screen.getByText('package.json')).toBeTruthy();
  expect(screen.queryByText('Visor')).toBeNull();

  // Send a prompt via the shared ComposerForm (bracketed paste + delayed Return).
  const composer = screen.getByRole('textbox', { name: 'Message Claude Code' });
  const editor = EditorView.findFromDOM(composer.closest('.cm-editor') as HTMLElement);

  expect(editor).not.toBeNull();
  act(() => {
    editor!.dispatch({ changes: { from: 0, to: 0, insert: 'Fix the failing test' } });
  });
  await view.user.click(screen.getByRole('button', { name: 'Send message' }));

  await waitFor(() => expect(inputs).toEqual(['\x1b[200~Fix the failing test\x1b[201~', '\r']));

  // Working status shows Stop button sending Escape for Claude Code.
  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ status: 'working', revision: 3 }));
  });

  const stopButton = await screen.findByRole('button', { name: 'Stop' });

  fireEvent.click(stopButton);
  await waitFor(() => expect(inputs.at(-1)).toBe('\x1b'));

  // Blocked status shows the pending tool name, lets the user cancel with Escape, and switches back.
  const openBeforeSwitch = latestStream();

  act(() => {
    openBeforeSwitch?.pushSnapshot(
      claudeSnapshot({
        status: 'blocked',
        tools: [{ id: 'tool-2', name: 'bash', arguments: '{"cmd":"rm"}', output: '' }],
        revision: 4,
      }),
    );
  });

  await screen.findByText('bash needs input in terminal');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(inputs.at(-1)).toBe('\x1b'));

  act(() => {
    openBeforeSwitch?.pushSnapshot(claudeSnapshot({ status: 'blocked', tools: [], revision: 5 }));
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

const openClaudeChat = async () => {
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
            harness: 'claude',
            mark: 'claude-code',
            name: 'Claude Code',
            interrupt: 'escape',
          });

        if (url.pathname === '/api/terminals/home/input' && request.method === 'POST') {
          const body = (await request.json()) as { data: string };

          inputs.push(body.data);

          return jsonResponse({ ok: true });
        }
      },
    },
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Open Claude Code chat view' }));
  await waitFor(() => expect(latestStream()).toBeDefined());

  return inputs;
};

test('lists available models in the shared ModelPicker and sends /model commands', async () => {
  const inputs = await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        model: 'claude-sonnet-4-6',
        availableModels: [
          { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6' },
          { id: 'claude-opus-4-6', label: 'Opus 4.6' },
        ],
        revision: 1,
      }),
    );
  });

  const trigger = await screen.findByRole('button', { name: /Model/i });

  expect(trigger.textContent).toContain('Sonnet 4.6');
  fireEvent.click(trigger);

  expect(await screen.findByRole('searchbox', { name: 'Search models' })).toBeTruthy();

  const opusRow = await screen.findByRole('row', { name: /Opus 4\.6/ });

  expect(screen.getByRole('button', { name: 'Open /model in terminal' })).toBeTruthy();
  fireEvent.click(opusRow);

  await waitFor(() => expect(inputs).toEqual(['\x1b[200~/model claude-opus-4-6\x1b[201~', '\r']));

  fireEvent.click(screen.getByRole('button', { name: /Model/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open /model in terminal' }));

  await waitFor(() => expect(inputs.at(-1)).toBe('/model\r'));
  await waitFor(() => expect(document.querySelector('[data-terminal-chat]')).toBeNull());
});

test('searches prior sessions in the toolbar picker, resumes Claude sessions, and opens /resume in terminal', async () => {
  const inputs = await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        state: 'waiting',
        sessionId: null,
        messages: [],
        tools: [],
        candidates: [
          {
            id: 'sess-mail',
            title: 'Fix email filters',
            updatedAt: '2026-11-26T07:00:00Z',
            active: false,
          },
          {
            id: 'sess-prev',
            title: 'Make Claude dotfiles portable',
            updatedAt: '2026-11-26T08:00:00Z',
            active: false,
          },
        ],
        revision: 1,
      }),
    );
  });

  const trigger = await screen.findByRole('button', { name: /Session/i });

  fireEvent.click(trigger);

  const search = await screen.findByRole('searchbox', { name: 'Search sessions' });

  fireEvent.change(search, { target: { value: 'dotfiles' } });

  expect(screen.queryByRole('option', { name: /Fix email filters/ })).toBeNull();

  const prevOption = await screen.findByRole('option', { name: /Make Claude dotfiles portable/ });

  expect(screen.getByRole('button', { name: 'Open /resume in terminal' })).toBeTruthy();
  fireEvent.click(prevOption);

  await waitFor(() =>
    expect(latestStream()?.url).toBe('/api/terminals/home/chat/events?sessionId=sess-prev'),
  );
  await waitFor(() => expect(inputs).toEqual(['\x1b[200~/resume sess-prev\x1b[201~', '\r']));

  fireEvent.click(screen.getByRole('button', { name: /Session/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open /resume in terminal' }));

  await waitFor(() => expect(inputs.at(-1)).toBe('/resume\r'));
  await waitFor(() => expect(document.querySelector('[data-terminal-chat]')).toBeNull());
});

test('renders single-select question prompts for tui-menu and prompt modes and sends encoded keystrokes', async () => {
  const inputs = await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        status: 'blocked',
        question: {
          id: 'q-menu',
          submitMode: 'tui-menu',
          questions: [
            {
              header: 'Database',
              question: 'Which database should we use?',
              options: [
                { label: 'SQLite', description: 'Local file' },
                { label: 'Postgres', description: 'Remote server' },
              ],
            },
          ],
        },
        revision: 1,
      }),
    );
  });

  await screen.findByText('Which database should we use?');
  expect(screen.queryByText(/needs input in terminal/i)).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Message Claude Code' })).toBeNull();

  fireEvent.click(screen.getByRole('option', { name: /Postgres/i }));
  await waitFor(() => expect(inputs).toEqual(['\x1b[B', '\r']));

  inputs.length = 0;

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        status: 'blocked',
        question: {
          id: 'q-prompt',
          submitMode: 'prompt',
          questions: [
            {
              question: 'Pick a package manager',
              options: [{ label: 'Bun' }, { label: 'pnpm' }],
            },
          ],
        },
        revision: 2,
      }),
    );
  });

  const heading = await screen.findByText('Pick a package manager');

  fireEvent.keyDown(heading, { key: '1' });
  await waitFor(() => expect(inputs).toEqual(['\x1b[200~Bun\x1b[201~', '\r']));
});

test('toggles multi-select question checkboxes, steps through multi-question prompts, and submits encoded steps', async () => {
  const inputs = await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        status: 'blocked',
        question: {
          id: 'q-multi',
          submitMode: 'tui-menu',
          questions: [
            {
              header: 'Checks',
              question: 'Select checks to run',
              multiSelect: true,
              options: [{ label: 'Lint' }, { label: 'Types' }, { label: 'Unit tests' }],
            },
            {
              header: 'Notes',
              question: 'Any extra instruction?',
              options: [{ label: 'None' }],
            },
          ],
        },
        revision: 1,
      }),
    );
  });

  await screen.findByText('Question 1 of 2');
  expect(screen.getByText('Checks')).toBeTruthy();

  fireEvent.click(screen.getByRole('checkbox', { name: /Lint/i }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Unit tests/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));

  await screen.findByText('Question 2 of 2');

  const customInput = screen.getByRole('textbox', { name: 'Your own answer' });

  fireEvent.change(customInput, { target: { value: 'Skip slow tests' } });
  fireEvent.submit(customInput.closest('form')!);

  await waitFor(() =>
    expect(inputs).toEqual([
      ' ',
      '\x1b[B',
      '\x1b[B',
      ' ',
      '\x1b[B',
      '\x1b[B',
      '\r',
      '\x1b[B',
      '\x1b[200~Skip slow tests\x1b[201~',
      '\r',
      '\r',
    ]),
  );
});

test('automatically loads earlier messages when scrolling near the top without a Load earlier button', async () => {
  await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        hasEarlier: true,
        messages: [{ id: 'm1', role: 'assistant', text: 'Latest message' }],
        revision: 1,
      }),
    );
  });

  await screen.findByText('Latest message');
  expect(screen.queryByRole('button', { name: 'Load earlier' })).toBeNull();

  const region = screen.getByRole('region', { name: 'Claude Code chat messages' });

  Object.defineProperty(region, 'clientHeight', { value: 400, configurable: true });
  Object.defineProperty(region, 'scrollHeight', { value: 1200, configurable: true });
  Object.defineProperty(region, 'scrollTop', { value: 40, writable: true, configurable: true });

  fireEvent.scroll(region);

  await waitFor(() => expect(latestStream()?.url).toContain('limit=120'));
});
