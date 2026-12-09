import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { requireTestHome } from '@visor/testing/isolation/isolation';

import { connectHarness } from './connect';

// oxlint-disable-next-line visor/comments -- the test preload sets HOME for Codex and Pi
// The test preload's home, where Codex's config and Pi's agent directory are found as in production.
const home = requireTestHome();
const codexHome = join(home, '.codex');
const piDirectory = join(home, '.pi', 'agent');

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'visor-mcp-connect-'));
});

afterEach(async () => {
  await Promise.all(
    [directory, codexHome, piDirectory].map((path) => rm(path, { recursive: true, force: true })),
  );
});

const ENDPOINT = 'http://127.0.0.1:4310/api/mcp';

const backend = () => {
  const clients = new Map<string, string>();
  let made = 0;

  const run = async ([, action, name = '', ...rest]: string[]) => {
    if (action === 'revoke') {
      if (!clients.delete(name)) throw new Error(`No MCP client is named ${name}.`);

      return '';
    }

    const token = `vmcp_token-${++made}`;

    clients.set(name, token);

    return JSON.stringify({
      client: { id: String(made), name, tier: rest[1] ?? 'act', createdAt: 1 },
      token,
      endpoint: ENDPOINT,
    });
  };

  return { run, clients };
};

it("adds Visor to Claude Code through Claude Code's own CLI, with the client's token in the header", async () => {
  const log = join(directory, 'claude.log');
  const claude = join(directory, 'claude');

  await writeFile(claude, `#!/bin/sh\nprintf '%s\\n' "$@" '--' >> '${log}'\n`, { mode: 0o700 });

  const { run, clients } = backend();
  const connected = await connectHarness('claude', 'read', { backend: run, claude });

  expect(connected).toEqual({ name: 'Claude Code', where: 'Claude Code (user scope)' });

  const calls = (await readFile(log, 'utf8')).split('\n--\n').map((call) => call.split('\n'));

  expect(calls[0]).toEqual(['mcp', 'remove', '--scope', 'user', 'visor']);
  expect(calls[1]).toEqual([
    'mcp',
    'add',
    '--transport',
    'http',
    '--scope',
    'user',
    'visor',
    ENDPOINT,
    '--header',
    `Authorization: Bearer ${clients.get('Claude Code')}`,
  ]);
});

it('revokes the token it made when the harness could not be given it', async () => {
  const claude = join(directory, 'claude');

  await writeFile(claude, '#!/bin/sh\necho "no such scope" >&2\nexit 3\n', { mode: 0o700 });

  const { run, clients } = backend();

  await expect(connectHarness('claude', undefined, { backend: run, claude })).rejects.toThrow(
    'claude mcp add failed: no such scope',
  );
  expect(clients.size).toBe(0);

  await expect(
    connectHarness('claude', undefined, { backend: run, claude: join(directory, 'absent') }),
  ).rejects.toThrow("isn't on your PATH");
  expect(clients.size).toBe(0);
});

const CODEX = `model = "gpt-5"

# my servers
[mcp_servers.docs]
url = "https://docs.example/mcp"

[mcp_servers.visor]
url = "http://127.0.0.1:9999/api/mcp"

[mcp_servers.visor.http_headers]
Authorization = "Bearer old"

[profiles.fast]
model = "gpt-5-mini"
`;

it("writes Codex's entry beside the rest of its config, replacing the one it wrote before", async () => {
  const file = join(codexHome, 'config.toml');

  await mkdir(codexHome, { recursive: true });
  await writeFile(file, CODEX, { mode: 0o640 });

  const { run, clients } = backend();

  await connectHarness('codex', undefined, { backend: run });

  const config = Bun.TOML.parse(await readFile(file, 'utf8')) as {
    model: string;
    profiles: unknown;
    mcp_servers: Record<string, unknown>;
  };

  expect(config.model).toBe('gpt-5');
  expect(config.profiles).toEqual({ fast: { model: 'gpt-5-mini' } });
  expect(config.mcp_servers).toEqual({
    docs: { url: 'https://docs.example/mcp' },
    visor: {
      url: ENDPOINT,
      http_headers: { Authorization: `Bearer ${clients.get('Codex')}` },
    },
  });
  expect(await readFile(file, 'utf8')).toContain('# my servers');
  expect((await stat(file)).mode & 0o777).toBe(0o640);

  await connectHarness('codex', undefined, { backend: run });

  const again = Bun.TOML.parse(await readFile(file, 'utf8')) as typeof config;

  expect(again.mcp_servers.visor).toEqual({
    url: ENDPOINT,
    http_headers: { Authorization: 'Bearer vmcp_token-2' },
  });
  expect([...clients.values()]).toEqual(['vmcp_token-2']);
});

it('makes a private config for a Codex that had none, and leaves an inline entry to the owner', async () => {
  const { run, clients } = backend();

  await connectHarness('codex', undefined, { backend: run });

  expect((await stat(join(codexHome, 'config.toml'))).mode & 0o777).toBe(0o600);

  const inline = 'mcp_servers = { visor = { url = "http://127.0.0.1:1/mcp" } }\n';

  await writeFile(join(codexHome, 'config.toml'), inline);

  await expect(connectHarness('codex', undefined, { backend: run })).rejects.toThrow('inline');
  expect(await readFile(join(codexHome, 'config.toml'), 'utf8')).toBe(inline);
  expect(clients.size).toBe(0);
});

it("adds Visor to Pi's servers, keeps the others, and writes through a link to the real file", async () => {
  const real = join(directory, 'dotfiles', 'mcp.json');

  await mkdir(piDirectory, { recursive: true });
  await mkdir(join(directory, 'dotfiles'));
  await writeFile(
    real,
    JSON.stringify({ mcpServers: { docs: { url: 'https://docs.example/mcp' } }, theme: 'dark' }),
  );
  await symlink(real, join(piDirectory, 'mcp.json'));

  const { run, clients } = backend();

  await connectHarness('pi', 'automation', { backend: run });

  expect(JSON.parse(await readFile(real, 'utf8'))).toEqual({
    mcpServers: {
      docs: { url: 'https://docs.example/mcp' },
      visor: { url: ENDPOINT, headers: { Authorization: `Bearer ${clients.get('Pi')}` } },
    },
    theme: 'dark',
  });

  await writeFile(real, '{ not json');

  await expect(connectHarness('pi', undefined, { backend: run })).rejects.toThrow(
    "isn't valid JSON",
  );
  expect(await readFile(real, 'utf8')).toBe('{ not json');
});
