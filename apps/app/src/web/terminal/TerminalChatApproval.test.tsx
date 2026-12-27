/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { rexPaneKey } from '@visor/shared/rex/rex';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { claudeSnapshot, jsonResponse } from './terminal-chat.fixture';
import { TerminalChatApproval } from './TerminalChatApproval';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-00000000000a';
const PROMPT = '0123456789abcdef';

const waiting = claudeSnapshot({
  status: 'blocked',
  promptId: PROMPT,
  approval: { title: 'Bash command needs approval', detail: 'bun test portal.test.ts' },
});

test('Allow answers the prompt that was read, once', async () => {
  const sent: unknown[] = [];

  await renderWebComponent(
    <TerminalChatApproval terminalId={rexPaneKey(SESSION, BLOCK)} snapshot={waiting} />,
    {
      handleRequest: async (request) => {
        const { pathname } = new URL(request.url);

        if (!pathname.endsWith('/respond')) return undefined;

        sent.push([decodeURIComponent(pathname), await request.json()]);

        return jsonResponse({ ok: true });
      },
    },
  );

  const card = screen.getByRole('group', { name: 'Bash command needs approval' });
  const allow = screen.getByRole('button', { name: 'Allow' });

  expect(card.textContent).toContain('bun test portal.test.ts');
  fireEvent.click(allow);
  await waitFor(() =>
    expect(sent).toEqual([
      [`/api/rex/blocks/${SESSION}/${BLOCK}/respond`, { kind: 'allow', promptId: PROMPT }],
    ]),
  );
  await waitFor(() => expect(allow.hasAttribute('disabled')).toBe(true));
});

test('nothing asks for approval outside Rex, for a subagent, or once the agent moved on', async () => {
  const pane = rexPaneKey(SESSION, BLOCK);

  await renderWebComponent(
    <>
      <TerminalChatApproval terminalId="home" snapshot={waiting} />
      <TerminalChatApproval terminalId={pane} snapshot={{ ...waiting, agentId: 'agent-1' }} />
      <TerminalChatApproval terminalId={pane} snapshot={{ ...waiting, status: 'working' }} />
    </>,
  );

  expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
});
