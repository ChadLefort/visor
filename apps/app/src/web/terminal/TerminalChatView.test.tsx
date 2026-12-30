/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { toastViews } from '@visor/ui/toasts/toast';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import {
  claudeHarness,
  claudeSnapshot,
  FakeEventSource,
  jsonResponse,
  latestStream,
  openTerminalChat,
  recordKeys,
  reply,
  shellRuns,
  TerminalPanel,
} from './terminal-chat.fixture';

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

  const messages = screen.getByRole('region', { name: 'Claude Code chat messages' });
  const jumpShown = () => Boolean(document.querySelector('.conversation-navigation[data-shown]'));

  expect(jumpShown()).toBe(false);
  Object.defineProperties(messages, {
    scrollHeight: { configurable: true, value: 2000 },
    clientHeight: { configurable: true, value: 500 },
  });
  messages.scrollTop = 1200;
  fireEvent.scroll(messages);
  await waitFor(() => expect(jumpShown()).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
  await waitFor(() => expect(jumpShown()).toBe(false));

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

  act(() => {
    latestStream()?.pushSnapshot(
      claudeSnapshot({
        queued: [{ id: 'queued-1', text: 'Fix the failing test', images: 0, handedBack: true }],
        revision: 5,
      }),
    );
  });

  await waitFor(() =>
    expect(waiting.textContent).toContain(
      "Not sent yet. Back in Claude Code's input box, so it goes with your next message.",
    ),
  );

  const openBeforeSwitch = latestStream();

  act(() => {
    openBeforeSwitch?.pushSnapshot(
      claudeSnapshot({ messages: [], tools: [], state: 'unsupported', revision: 6 }),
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
  await openTerminalChat();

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
        desktop: fakeDesktopBridge({ restartBackend: async () => {} }),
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
