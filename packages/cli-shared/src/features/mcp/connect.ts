import { chmod, mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import {
  AGENT_MCP_SERVER,
  CreatedMcpClientSchema,
  MCP_CALL_MINUTES,
  McpClientsSchema,
} from '@visor/shared/tools/agent-mcp';
import { execa } from 'execa';
import * as z from 'zod/mini';

export const HARNESSES = { claude: 'Claude Code', codex: 'Codex', pi: 'Pi' } as const;

type HarnessId = keyof typeof HARNESSES;

export const isHarness = (value: string | undefined): value is HarnessId =>
  value !== undefined && Object.hasOwn(HARNESSES, value);

const ConnectionSchema = z.extend(CreatedMcpClientSchema, { endpoint: z.url() });

type Connection = z.infer<typeof ConnectionSchema>;

type ConnectDependencies = {
  backend: (args: string[]) => Promise<string>;
};

// A config file holds other servers' tokens too, so a new one is private and an old one keeps its mode.
const replaceFile = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });

  // Through a link, so a config stowed from a dotfiles repo stays a link.
  const target = await realpath(path).catch(() => path);

  const mode = await stat(target).then(
    ({ mode }) => mode & 0o777,
    () => 0o600,
  );

  await writeFileAtomic(target, text, mode);
  // oxlint-disable-next-line visor/comments -- POSIX umask masks the mode given at create
  // The umask can drop bits from the mode the file is created with.
  await chmod(target, mode);
};

const readOptional = async (path: string) => {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return undefined;

    throw error;
  }
};

const bearer = (token: string) => `Bearer ${token}`;

const connectClaude = async ({ endpoint, token }: Connection) => {
  const run = (args: string[]) => execa('claude', args, { stdin: 'ignore', reject: false });

  // Adding over an entry of the same name fails, and one from an earlier connect holds a dead token.
  await run(['mcp', 'remove', '--scope', 'user', AGENT_MCP_SERVER]);

  const added = await run([
    'mcp',
    'add',
    '--transport',
    'http',
    '--scope',
    'user',
    AGENT_MCP_SERVER,
    endpoint,
    '--header',
    `Authorization: ${bearer(token)}`,
  ]);

  if (added.exitCode !== 0) {
    throw new Error(
      added.exitCode === undefined
        ? "Claude Code's CLI (claude) isn't on your PATH."
        : `claude mcp add failed: ${String(added.stderr || added.stdout).trim()}`,
    );
  }

  return 'Claude Code (user scope)';
};

const TABLE = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/;
const OWN_TABLE = `mcp_servers.${AGENT_MCP_SERVER}`;

// The ways TOML can spell the entry without a table of its own, which this leaves to the owner.
const INLINE = new RegExp(
  `^\\s*(?:mcp_servers\\s*=|mcp_servers\\.${AGENT_MCP_SERVER}\\s*[.=]|${AGENT_MCP_SERVER}\\s*[.=])`,
);

const withoutOwnTables = (text: string) => {
  let table = '';
  const kept: string[] = [];

  for (const line of text.split('\n')) {
    table = TABLE.exec(line)?.[1] ?? table;

    const own = table === OWN_TABLE || table.startsWith(`${OWN_TABLE}.`);

    if (!own && INLINE.test(line) && (table === '' || table === 'mcp_servers')) {
      throw new Error(
        `Codex's config.toml sets mcp_servers.${AGENT_MCP_SERVER} inline, which Visor leaves alone. Remove that entry and connect again.`,
      );
    }

    if (!own) kept.push(line);
  }

  return kept.join('\n').trimEnd();
};

// oxlint-disable-next-line visor/comments -- Codex stops a tool call after 60 seconds by default
const CODEX_TOOL_SECONDS = (MCP_CALL_MINUTES + 1) * 60;

/** Codex's own `mcp add` takes no header, so the entry is written beside whatever the file holds. */
const connectCodex = async ({ endpoint, token }: Connection) => {
  const file = join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'config.toml');
  const rest = withoutOwnTables((await readOptional(file)) ?? '');

  const entry = [
    `[${OWN_TABLE}]`,
    `url = ${JSON.stringify(endpoint)}`,
    `http_headers = { Authorization = ${JSON.stringify(bearer(token))} }`,
    `tool_timeout_sec = ${CODEX_TOOL_SECONDS}`,
  ].join('\n');

  await replaceFile(file, `${rest ? `${rest}\n\n` : ''}${entry}\n`);

  return file;
};

const PiConfigSchema = z.looseObject({
  mcpServers: z.optional(z.record(z.string(), z.unknown())),
});

const connectPi = async ({ endpoint, token }: Connection) => {
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');
  const file = join(getAgentDir(), 'mcp.json');
  const text = await readOptional(file);
  let config: z.infer<typeof PiConfigSchema> = {};

  if (text?.trim()) {
    try {
      config = PiConfigSchema.parse(JSON.parse(text));
    } catch {
      throw new Error(`${file} isn't valid JSON, so Visor left it alone.`);
    }
  }

  const servers = {
    ...config.mcpServers,
    [AGENT_MCP_SERVER]: {
      url: endpoint,
      headers: { Authorization: bearer(token) },
      // oxlint-disable-next-line visor/comments -- Pi stays on the 2025 spec with a server that speaks both
      protocol: '2026-07-28',
    },
  };

  await replaceFile(file, `${JSON.stringify({ ...config, mcpServers: servers }, null, 2)}\n`);

  return file;
};

const heldTier = async (name: string, { backend }: ConnectDependencies) => {
  const { clients } = McpClientsSchema.parse(
    JSON.parse(await backend(['token', 'list', '--json'])),
  );

  return clients.find((client) => client.name === name)?.tier;
};

export const connectHarness = async (
  harness: HarnessId,
  asked: string | undefined,
  { backend }: ConnectDependencies,
) => {
  const name = HARNESSES[harness];
  const tier = asked ?? (await heldTier(name, { backend }));

  await backend(['token', 'revoke', name]).catch(() => undefined);

  const connection = ConnectionSchema.parse(
    JSON.parse(
      await backend(['token', 'create', name, ...(tier ? ['--tier', tier] : []), '--json']),
    ),
  );

  try {
    if (harness === 'claude') return { name, where: await connectClaude(connection) };

    if (harness === 'codex') return { name, where: await connectCodex(connection) };

    return { name, where: await connectPi(connection) };
  } catch (error) {
    await backend(['token', 'revoke', name]).catch(() => undefined);

    throw error;
  }
};
