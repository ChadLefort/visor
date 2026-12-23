/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';

import { renderWebComponent } from '~/web/testing/render.fixture';

import {
  claudeSnapshot,
  FakeEventSource,
  latestStream,
  openClaudeChat,
  recordKeys,
  reply,
  shellRuns,
  TerminalPanel,
} from './terminal-chat.fixture';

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

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        workflows: [
          {
            id: 'wf_1',
            name: 'review-changes',
            state: 'running',
            progress: 'Running · 0 of 1 finished',
            agents: [{ id: 'checker', name: 'Check tests', state: 'running' }],
          },
        ],
        revision: 1,
      }),
    );
  });

  fireEvent.click(await screen.findByRole('button', { name: 'Agent: Main session' }));

  const run = await screen.findByRole('group', { name: /review-changes.*0 of 1 finished/ });

  fireEvent.click(within(run).getByRole('option', { name: /Check tests/ }));

  await waitFor(() =>
    expect(latestStream()?.url).toBe('/api/terminals/home/chat/events?agentId=checker'),
  );
});
