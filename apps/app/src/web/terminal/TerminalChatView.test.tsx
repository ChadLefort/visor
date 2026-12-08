/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import {
  TERMINAL_CHAT_EVENTS,
  TERMINAL_CHAT_LIMITS,
  TerminalChatKeyStepsSchema,
} from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';
import type { TerminalChatStatus } from '@visor/shared/terminal/terminal-harness';
import { testQueryClient } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toasts/toast';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { terminalHarnessKey } from './harnesses';

await mock.module('./TerminalView', () => ({
  TerminalView: () => <div className="terminal-view">Terminal emulator</div>,
}));

const { TerminalPanel } = await import('./TerminalPanel');

const shellRuns = (status: TerminalChatStatus, client = testQueryClient()) => {
  client.setQueryData(terminalHarnessKey('home'), { terminalId: 'home', status });

  return client;
};

const claudeHarness: TerminalChatStatus = {
  harness: 'claude',
  mark: 'claude-code',
  name: 'Claude Code',
  interrupt: 'escape',
};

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

const reply = (id: string, text: string) => ({ id, role: 'assistant' as const, text });

const jsonResponse = (data: unknown) =>
  new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

const recordKeys = async (request: Request, inputs: string[], sent: string[] = []) => {
  const { steps, message } = TerminalChatKeyStepsSchema.parse(await request.json());

  for (const step of steps) inputs.push(step.kind === 'paste' ? `paste:${step.text}` : step.key);

  if (message) sent.push(message.text);

  return jsonResponse({ ok: true });
};

test('hides the harness toggle button for a plain shell, which the page never polls', async () => {
  const requested: string[] = [];

  await renderWebComponent(
    <TerminalPanel
      id="home"
      directory="/workspace"
      full={false}
      onFullChange={() => {}}
      onClose={() => {}}
    />,
    {
      handleRequest: (request) => {
        requested.push(new URL(request.url).pathname);

        return undefined;
      },
    },
  );

  await waitFor(() => expect(screen.getByText('Terminal emulator')).toBeTruthy());
  expect(screen.queryByRole('button', { name: /chat view/i })).toBeNull();
  expect(FakeEventSource.instances).toHaveLength(0);
  expect(requested).toEqual([]);
});

test('toggles into chat view, streams messages and tools, sends prompts, and switches back', async () => {
  const inputs: string[] = [];
  const sent: string[] = [];
  let sentNow = 0;

  const view = await renderWebComponent(
    <TerminalPanel
      id="home"
      directory="/workspace"
      full={false}
      onFullChange={() => {}}
      onClose={() => {}}
    />,
    {
      queryClient: shellRuns(claudeHarness),
      handleRequest: async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/keys' && request.method === 'POST') {
          return recordKeys(request, inputs, sent);
        }

        if (url.pathname === '/api/terminals/home/chat/send-now' && request.method === 'POST') {
          sentNow += 1;

          return jsonResponse({ ok: true });
        }
      },
    },
  );

  const toggle = await screen.findByRole('button', { name: 'Open Claude Code chat view' });

  fireEvent.click(toggle);

  await waitFor(() => expect(latestStream()?.url).toBe('/api/terminals/home/chat/events'));

  const loading = screen.getByRole('status', { name: 'Waiting for Claude Code...' });

  const loadingSides = [...loading.querySelectorAll('[data-skeleton-role]')].map((node) =>
    node.getAttribute('data-skeleton-role'),
  );

  expect(loading.hasAttribute('data-messages-skeleton')).toBe(true);
  expect(loadingSides.length).toBeGreaterThanOrEqual(8);
  expect(loadingSides.every((side, index) => index === 0 || side !== loadingSides[index - 1])).toBe(
    true,
  );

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

  await screen.findByText('New Claude Code session. Send a message below to start.');

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({ state: 'waiting', sessionId: null, messages: [], tools: [], revision: 1 }),
    );
  });

  await screen.findByText(
    'New Claude Code session. Send a message below, or pick an existing session.',
  );
  expect(screen.getByRole('button', { name: /Session/i })).toBeTruthy();

  expect(screen.getByText('Terminal emulator')).toBeTruthy();

  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ hasEarlier: true, revision: 2 }));
  });

  await screen.findByText('Running tests now.');
  expect(screen.getByText('Check the build')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Model/i }).textContent).toContain('claude-sonnet-4-6');
  expect(screen.getByText('package.json')).toBeTruthy();
  expect(screen.queryByText('Visor')).toBeNull();

  const composer = screen.getByRole('textbox', { name: 'Message Claude Code' });
  const editor = EditorView.findFromDOM(composer);

  expect(editor).not.toBeNull();
  act(() => {
    editor!.dispatch({ changes: { from: 0, to: 0, insert: 'Fix the failing test' } });
  });
  await view.user.click(screen.getByRole('button', { name: 'Send message' }));

  await waitFor(() => expect(inputs).toEqual(['paste:Fix the failing test', 'enter']));
  expect(sent).toEqual(['Fix the failing test']);

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        queued: [{ id: 'queued-1', text: 'Fix the failing test', images: 0 }],
        revision: 3,
      }),
    );
  });

  const waiting = await screen.findByRole('region', { name: 'Messages waiting for Claude Code' });

  expect(waiting.textContent).toContain('Fix the failing test');
  expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        queued: [{ id: 'queued-1', text: 'Fix the failing test', images: 0 }],
        canSendNow: true,
        revision: 4,
      }),
    );
  });

  await view.user.click(await screen.findByRole('button', { name: 'Send now' }));
  await waitFor(() => expect(sentNow).toBe(1));

  const openBeforeSwitch = latestStream();

  act(() => {
    openBeforeSwitch?.pushSnapshot(
      claudeSnapshot({ messages: [], tools: [], state: 'unsupported', revision: 5 }),
    );
  });

  await screen.findByText('This terminal is not running a supported chat harness.');
  fireEvent.click(screen.getByRole('button', { name: 'Switch to terminal' }));

  await waitFor(() => expect(screen.queryByRole('region', { name: /chat messages/i })).toBeNull());
  expect(openBeforeSwitch?.closed).toBe(true);
  expect(screen.getByRole('button', { name: 'Open Claude Code chat view' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Open Claude Code chat view' }));
  await screen.findByRole('region', { name: 'Claude Code chat messages' });

  act(() => void shellRuns({ harness: null }, view.queryClient));

  await waitFor(() => expect(screen.queryByRole('region', { name: /chat messages/i })).toBeNull());
  expect(screen.queryByRole('button', { name: /chat view/i })).toBeNull();
});

const openClaudeChat = async () => {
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
      queryClient: shellRuns(claudeHarness),
      handleRequest: async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/keys' && request.method === 'POST') {
          return recordKeys(request, inputs);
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

  await waitFor(() => expect(inputs).toEqual(['paste:/model claude-opus-4-6', 'enter']));
  expect(screen.getByRole('button', { name: /Model/i }).textContent).toContain('Opus 4.6');

  fireEvent.click(screen.getByRole('button', { name: /Model/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open /model in terminal' }));

  await waitFor(() => expect(inputs.slice(-2)).toEqual(['paste:/model', 'enter']));
  await waitFor(() => expect(screen.queryByRole('region', { name: /chat messages/i })).toBeNull());
});

test("shows the agent's thinking as ghost text and sets its effort from the picker or /thinking", async () => {
  const inputs = await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        thinkingLevel: 'medium',
        messages: [
          { id: 'u1', role: 'user', text: 'Check the build' },
          { id: 'a1:thinking:0', role: 'assistant', text: '', thinking: 'Read the logs first.' },
          { id: 'a1', role: 'assistant', text: 'Running tests now.' },
        ],
      }),
    );
  });

  const trace = await screen.findByRole('group', { name: 'Thinking' });

  expect(trace.textContent).toBe('Read the logs first.');

  const level = screen.getByRole('button', { name: /Thinking level/ });

  expect(level.textContent).toContain('medium');
  fireEvent.click(level);
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'high' }));
  await waitFor(() => expect(inputs).toEqual(['paste:/effort high', 'enter']));

  const send = (text: string) => {
    const editor = EditorView.findFromDOM(
      screen.getByRole('textbox', { name: 'Message Claude Code' }),
    );

    act(() => {
      editor?.dispatch({ changes: { from: 0, insert: text } });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  };

  send('/thinking MAX');
  await waitFor(() => expect(inputs.slice(-2)).toEqual(['paste:/effort max', 'enter']));

  send('/thinking');
  await waitFor(() => expect(inputs.slice(-2)).toEqual(['paste:/effort', 'enter']));
  await waitFor(() => expect(screen.queryByRole('region', { name: /chat messages/i })).toBeNull());
});

test('opens /models in terminal for OpenCode instead of sending an unsupported /model command', async () => {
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
      queryClient: shellRuns({
        harness: 'opencode',
        mark: 'opencode',
        name: 'OpenCode',
        interrupt: 'escape',
      }),
      handleRequest: async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/keys' && request.method === 'POST') {
          return recordKeys(request, inputs);
        }
      },
    },
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Open OpenCode chat view' }));
  await waitFor(() => expect(latestStream()).toBeDefined());

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        harness: 'opencode',
        mark: 'opencode',
        name: 'OpenCode',
        model: 'openai/gpt-5.4',
        availableModels: [
          { id: 'openai/gpt-5.4', label: 'gpt-5.4' },
          { id: 'github-copilot/claude-opus-5.5', label: 'claude-opus-5.5' },
        ],
        revision: 1,
      }),
    );
  });

  fireEvent.click(await screen.findByRole('button', { name: /Model/i }));
  expect(await screen.findByRole('button', { name: 'Open /models in terminal' })).toBeTruthy();

  fireEvent.click(await screen.findByRole('row', { name: /claude-opus-5\.5/ }));

  await waitFor(() => expect(inputs).toEqual(['paste:/models', 'enter']));
  await waitFor(() => expect(screen.queryByRole('region', { name: /chat messages/i })).toBeNull());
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
            label: 'Fix email filters',
            updatedAt: '2026-11-26T07:00:00Z',
          },
          {
            id: 'sess-prev',
            title: 'Make Claude dotfiles portable',
            label: 'Make Claude dotfiles portable',
            updatedAt: '2026-11-26T08:00:00Z',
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
  await waitFor(() => expect(inputs).toEqual(['paste:/resume sess-prev', 'enter']));

  fireEvent.click(screen.getByRole('button', { name: /Session/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open /resume in terminal' }));

  await waitFor(() => expect(inputs.slice(-2)).toEqual(['paste:/resume', 'enter']));
  await waitFor(() => expect(screen.queryByRole('region', { name: /chat messages/i })).toBeNull());
});

test('opens the terminal picker for a harness that cannot resume a session directly', async () => {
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
      queryClient: shellRuns({ harness: 'pi', mark: 'pi', name: 'Pi', interrupt: 'escape' }),
      handleRequest: async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/keys' && request.method === 'POST') {
          return recordKeys(request, inputs);
        }
      },
    },
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Open Pi chat view' }));
  await waitFor(() => expect(latestStream()).toBeDefined());

  const stream = latestStream();

  act(() => {
    stream?.pushSnapshot(
      claudeSnapshot({
        harness: 'pi',
        mark: 'pi',
        name: 'Pi',
        candidates: [
          {
            id: 'sess-1',
            title: 'Build check',
            label: 'Build check',
            updatedAt: '2026-11-26T08:00:00Z',
          },
          {
            id: 'sess-old',
            title: 'Older work',
            label: 'Older work',
            updatedAt: '2026-11-25T08:00:00Z',
          },
        ],
        revision: 1,
      }),
    );
  });

  fireEvent.click(await screen.findByRole('button', { name: /Session/i }));
  fireEvent.click(await screen.findByRole('option', { name: /Older work/ }));

  await waitFor(() => expect(inputs).toEqual(['paste:/resume', 'enter']));
  await waitFor(() => expect(screen.queryByRole('region', { name: /chat messages/i })).toBeNull());
  expect(stream?.url).toBe('/api/terminals/home/chat/events');
  expect(FakeEventSource.instances.some((source) => source.url.includes('sess-old'))).toBe(false);
});

test('renders single-select question prompts for tui-menu and prompt modes and sends encoded keystrokes', async () => {
  const inputs = await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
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
  await waitFor(() => expect(inputs).toEqual(['down', 'enter']));

  inputs.length = 0;

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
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
  await waitFor(() => expect(inputs).toEqual(['paste:Bun', 'enter']));
});

test('toggles multi-select question checkboxes, steps through multi-question prompts, and submits encoded steps', async () => {
  const inputs = await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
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
      'space',
      'down',
      'down',
      'space',
      'down',
      'down',
      'enter',
      'down',
      'paste:Skip slow tests',
      'enter',
      'enter',
    ]),
  );
});

test('keeps the messages newer ones push out of the window until the session changes', async () => {
  await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        messages: [reply('m1', 'First reply'), reply('m2', 'Second reply')],
        revision: 1,
      }),
    );
  });

  await screen.findByText('First reply');

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        messages: [reply('m2', 'Second reply'), reply('m3', 'Third reply')],
        revision: 2,
      }),
    );
  });

  await screen.findByText('Third reply');
  expect(screen.getByText('First reply')).toBeTruthy();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        sessionId: 'sess-2',
        messages: [reply('n1', 'New session reply')],
        revision: 3,
      }),
    );
  });

  await screen.findByText('New session reply');
  expect(screen.queryByText('First reply')).toBeNull();
});

test("shows a subagent's transcript only to read, and the session's again", async () => {
  await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ revision: 1 }));
  });

  await screen.findByText('Running tests now.');
  expect(screen.queryByRole('button', { name: /^Agent:/ })).toBeNull();

  const agents: TerminalChatSnapshot['agents'] = [
    {
      id: 'agent-1',
      name: 'Explore',
      description: 'Find the routes',
      state: 'running',
    },
    { id: 'agent-2', name: 'Reviewer', state: 'done' },
  ];

  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ agents, revision: 2 }));
  });

  fireEvent.click(await screen.findByRole('button', { name: 'Agent: Main session' }));
  expect(screen.getByRole('option', { name: /Reviewer/ }).textContent).toContain('Done');
  fireEvent.click(screen.getByRole('option', { name: /Explore/ }));

  await waitFor(() =>
    expect(latestStream()?.url).toBe('/api/terminals/home/chat/events?agentId=agent-1'),
  );

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        agentId: 'agent-1',
        agents,
        status: 'working',
        messages: [reply('s1', 'The routes live in server.')],
        tools: [],
        revision: 1,
      }),
    );
  });

  await screen.findByText('The routes live in server.');
  expect(screen.queryByText('Running tests now.')).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Message Claude Code' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Agent: Explore' }));
  fireEvent.click(await screen.findByRole('option', { name: /Main session/ }));

  await waitFor(() => expect(latestStream()?.url).toBe('/api/terminals/home/chat/events'));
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

  await waitFor(() =>
    expect(latestStream()?.url).toContain(
      `limit=${TERMINAL_CHAT_LIMITS.default + TERMINAL_CHAT_LIMITS.step}`,
    ),
  );
});

test('keeps the reader on the same messages when a page of earlier ones lands above them', async () => {
  const call = (id: string) => ({
    id,
    role: 'tool' as const,
    text: '',
    toolName: 'bash',
    toolCallId: id,
    toolPhase: 'call' as const,
    toolArguments: '{"command":"ls"}',
  });

  await openClaudeChat();

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        hasEarlier: true,
        messages: [call('t3'), reply('m4', 'Fourth reply')],
        tools: [],
        revision: 1,
      }),
    );
  });

  await screen.findByText('Fourth reply');

  const region = screen.getByRole('region', { name: 'Claude Code chat messages' });
  const reply4 = region.querySelector('.timeline-content')?.children[1];
  let reply4Top = 120;

  Object.defineProperty(reply4, 'offsetTop', { get: () => reply4Top, configurable: true });
  Object.defineProperty(region, 'clientHeight', { value: 400, configurable: true });
  Object.defineProperty(region, 'scrollHeight', { value: 3000, configurable: true });
  Object.defineProperty(region, 'scrollTop', { value: 900, writable: true, configurable: true });
  fireEvent.scroll(region);
  await waitFor(() =>
    expect(latestStream()?.url).toContain(
      `limit=${TERMINAL_CHAT_LIMITS.default + TERMINAL_CHAT_LIMITS.step}`,
    ),
  );

  act(() => {
    reply4Top = 760;
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        messages: [reply('m1', 'First reply'), call('t2'), call('t3'), reply('m4', 'Fourth reply')],
        tools: [],
        revision: 1,
      }),
    );
  });

  await screen.findByText('First reply');
  expect(region.scrollTop).toBe(900 + 760 - 120);
});

test('restores the composer draft when sending a prompt fails and toasts terminal shortcut errors', async () => {
  const view = await renderWebComponent(
    <TerminalPanel
      id="home"
      directory="/workspace"
      full={false}
      onFullChange={() => {}}
      onClose={() => {}}
    />,
    {
      queryClient: shellRuns(claudeHarness),
      handleRequest: (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/terminals/home/keys' && request.method === 'POST') {
          return new Response(JSON.stringify({ error: 'Terminal unavailable.' }), {
            status: 502,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      },
    },
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Open Claude Code chat view' }));
  await waitFor(() => expect(latestStream()).toBeDefined());

  act(() => {
    latestStream()?.pushSnapshot(claudeSnapshot({ revision: 1 }));
  });

  const composer = await screen.findByRole('textbox', { name: 'Message Claude Code' });
  const editor = EditorView.findFromDOM(composer);

  expect(editor).not.toBeNull();
  act(() => {
    editor!.dispatch({ changes: { from: 0, to: 0, insert: 'Keep this draft' } });
  });

  await view.user.click(screen.getByRole('button', { name: 'Send message' }));

  await screen.findByText('Terminal unavailable.');
  await waitFor(() => expect(editor!.state.doc.toString()).toBe('Keep this draft'));

  fireEvent.click(screen.getByRole('button', { name: /Session/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open /resume in terminal' }));

  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ title: "Couldn't open session picker in terminal" }),
    ),
  );
});

test('shows Claude artifact cards as claude.ai links on web and updates retained cards to their latest title', async () => {
  await openClaudeChat();

  const draft = {
    id: 'Pegyn9nkfvQ1RM5TEmgawf',
    title: 'Draft canvas',
    url: 'https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf',
  };

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        artifacts: [draft],
        messages: [
          {
            id: 'u1:res:0',
            role: 'tool',
            text: '[{"type":"text","text":"created"}]',
            toolName: 'bash',
            toolCallId: 'tu-1',
            toolPhase: 'result',
            artifacts: [draft],
          },
          reply('a1', 'Created the canvas.'),
        ],
        tools: [],
        revision: 1,
      }),
    );
  });

  const link = await screen.findByRole('link', { name: 'Open Draft canvas on claude.ai' });

  expect(link.getAttribute('href')).toBe(draft.url);
  expect(link.getAttribute('target')).toBe('_blank');

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        artifacts: [{ ...draft, title: 'Final canvas' }],
        messages: [reply('a1', 'Created the canvas.'), reply('a2', 'Renamed it.')],
        tools: [],
        revision: 2,
      }),
    );
  });

  const updated = await screen.findByRole('link', { name: 'Open Final canvas on claude.ai' });

  expect(updated.getAttribute('href')).toBe(draft.url);
});

test('opens Claude artifact cards in the conversation desktop browser pane and exits full screen', async () => {
  const originalGet = customElements.get.bind(customElements);
  const opened: unknown[] = [];
  const fullStates: boolean[] = [];

  customElements.get = (name: string) =>
    name === 'electrobun-webview' ? HTMLElement : originalGet(name);

  try {
    await renderWebComponent(
      <TerminalPanel
        id="home"
        directory="/workspace"
        full
        browserTarget={{ key: 'chat-1' }}
        onFullChange={(next) => fullStates.push(next)}
        onClose={() => {}}
      />,
      {
        queryClient: shellRuns(claudeHarness),
        handleRequest: async (request) => {
          const url = new URL(request.url);

          if (url.pathname === '/api/tickets/chat-1/open-browser' && request.method === 'POST') {
            opened.push(await request.json());

            return jsonResponse({ ok: true });
          }
        },
      },
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Open Claude Code chat view' }));
    await waitFor(() => expect(latestStream()).toBeDefined());

    const artifact = {
      id: 'MEM5dpiWzY46eBFfYLL9ZD',
      title: 'Design system',
      url: 'https://claude.ai/artifact/MEM5dpiWzY46eBFfYLL9ZD',
    };

    act(() => {
      latestStream()?.pushSnapshot(
        claudeSnapshot({
          artifacts: [artifact],
          messages: [
            {
              id: 'u1:res:0',
              role: 'tool',
              text: '[{"type":"text","text":"published"}]',
              toolName: 'codemode',
              toolCallId: 'tu-1',
              toolPhase: 'result',
              artifacts: [artifact],
            },
          ],
          tools: [],
          revision: 1,
        }),
      );
    });

    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Design system in browser pane' }),
    );

    expect(fullStates).toEqual([false]);
    await waitFor(() => expect(opened).toEqual([{ url: artifact.url }]));
  } finally {
    customElements.get = originalGet;
  }
});
