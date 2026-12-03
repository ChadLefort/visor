/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { McpClient } from '@visor/shared/tools/agent-mcp';
import { renderComponent } from '@visor/testing/render.fixture';

import { McpClients } from './McpClients';

const CODEX: McpClient = { id: 'c-1', name: 'Codex', tier: 'read', createdAt: 1_700_000_000_000 };

const TOKEN = 'vmcp_fixture-token';

const PASSWORD = 'fixture-password';

const fixtureServer = () => {
  let clients: McpClient[] = [CODEX];
  const revoked: string[] = [];

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/mcp-clients' && request.method === 'GET') return Response.json({ clients });

    if (path === '/api/mcp-clients' && request.method === 'POST') {
      const { password, ...body } = (await request.json()) as {
        name: string;
        tier: McpClient['tier'];
        password: string;
      };

      if (password !== PASSWORD) {
        return Response.json({ error: 'Password is incorrect.' }, { status: 401 });
      }

      if (clients.some((client) => client.name === body.name)) {
        return Response.json({ error: 'An MCP client is already named that.' }, { status: 400 });
      }

      const client = { id: 'c-2', ...body, createdAt: 1_710_000_000_000 };

      clients = [...clients, client];

      return Response.json({ client, token: TOKEN }, { status: 201 });
    }

    if (path === '/api/mcp-clients/revoke') {
      const { name } = (await request.json()) as { name: string };

      revoked.push(name);
      clients = clients.filter((client) => client.name !== name);

      return Response.json({ revoked: true });
    }
  };

  return { handleRequest, revoked };
};

it('lists clients, or says there are none yet', async () => {
  renderComponent(<McpClients />, {
    handleRequest: () => Response.json({ clients: [] }),
  });

  expect(await screen.findByText('No MCP clients yet.')).toBeTruthy();
});

it('shows each client with its access and use, and a new token once', async () => {
  const server = fixtureServer();
  const { user } = renderComponent(<McpClients />, { handleRequest: server.handleRequest });
  const list = await screen.findByRole('list', { name: 'MCP clients' });

  expect(within(list).getByText('Codex')).toBeTruthy();
  expect(within(list).getByText('Read')).toBeTruthy();
  expect(within(list).getByText(/Never used/)).toBeTruthy();

  await user.type(screen.getByLabelText('Client name'), 'Claude Code');
  expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Act/ }).checked).toBe(true);
  await user.click(screen.getByRole('radio', { name: /^Automation/ }));
  await user.type(screen.getByLabelText('Current password'), PASSWORD);
  await user.click(screen.getByRole('button', { name: 'Create token' }));

  const panel = await screen.findByRole('region', { name: 'Token for Claude Code' });

  expect(within(panel).getByText(TOKEN)).toBeTruthy();
  expect(within(panel).getByText(`Authorization: Bearer ${TOKEN}`)).toBeTruthy();
  expect(within(panel).getByText(`${window.location.origin}/api/mcp`)).toBeTruthy();
  expect(within(panel).getByText(/will not be shown again/)).toBeTruthy();
  expect(await within(list).findByText('Claude Code')).toBeTruthy();
  expect(within(list).getByText('Automation')).toBeTruthy();

  await user.click(within(panel).getByRole('button', { name: 'Done' }));
  expect(screen.queryByText(TOKEN, { exact: false })).toBeNull();
});

it("shows the server's reason when a name is taken, keeping the draft", async () => {
  const server = fixtureServer();
  const { user } = renderComponent(<McpClients />, { handleRequest: server.handleRequest });

  await screen.findByText('Codex');
  await user.type(screen.getByLabelText('Client name'), 'Codex');
  await user.type(screen.getByLabelText('Current password'), PASSWORD);
  await user.click(screen.getByRole('button', { name: 'Create token' }));

  expect(await screen.findByText('An MCP client is already named that.')).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Client name').value).toBe('Codex');
  expect(screen.queryByRole('region', { name: /^Token for/ })).toBeNull();
});

it('makes no token when the password is wrong, and says so', async () => {
  const server = fixtureServer();
  const { user } = renderComponent(<McpClients />, { handleRequest: server.handleRequest });

  await screen.findByText('Codex');
  await user.type(screen.getByLabelText('Client name'), 'Claude Code');
  await user.type(screen.getByLabelText('Current password'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: 'Create token' }));

  expect(await screen.findByText('Password is incorrect.')).toBeTruthy();
  expect(screen.queryByRole('region', { name: /^Token for/ })).toBeNull();
});

it('asks before removing a client, then removes it', async () => {
  const server = fixtureServer();
  const { user } = renderComponent(<McpClients />, { handleRequest: server.handleRequest });

  await user.click(await screen.findByRole('button', { name: 'Remove Codex' }));

  const dialog = await screen.findByRole('alertdialog');

  expect(server.revoked).toEqual([]);
  await user.click(within(dialog).getByRole('button', { name: 'Remove client' }));

  expect(await screen.findByText('No MCP clients yet.')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(server.revoked).toEqual(['Codex']);
});
