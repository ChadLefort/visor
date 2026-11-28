import { chmod, mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { AGENT_MCP_SERVER, CreatedMcpClientSchema } from '@visor/shared/agent-mcp';
import { isMissing } from '@visor/shared/fs-errors';
import { execa } from 'execa';
import * as z from 'zod/mini';

/** The harnesses `visor mcp connect` knows how to hand Visor's endpoint and a token of their own. */
export const HARNESSES = { claude: 'Claude Code', codex: 'Codex', pi: 'Pi' } as const;

type HarnessId = keyof typeof HARNESSES;

export const isHarness = (value: string | undefined): value is HarnessId =>
  value !== undefined && Object.hasOwn(HARNESSES, value);

const ConnectionSchema = z.extend(CreatedMcpClientSchema, { endpoint: z.url() });

type Connection = z.infer<typeof ConnectionSchema>;

type ConnectDependencies = {
  /** Runs the backend's `mcp` command and resolves with what it printed; rejects when it fails. */
  backend: (args: string[]) => Promise<string>;
  /** Claude Code's own CLI, which writes its entry itself. */
  claude?: string;
  codexHome?: string;
  piFolder?: string;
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

  const draft = `${target}.visor-${process.pid}`;

  await writeFile(draft, text, { mode: 0o600 });
  await chmod(draft, mode);
  await rename(draft, target);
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

const connectClaude = async ({ endpoint, token }: Connection, claude: string) => {
  const run = (args: string[]) => execa(claude, args, { stdin: 'ignore', reject: false });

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

  if (added.exitCode !== 0)
    throw new Error(
      added.exitCode === undefined
        ? "Claude Code's CLI (claude) isn't on your PATH."
        : `claude mcp add failed: ${String(added.stderr || added.stdout).trim()}`,
    );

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

    if (!own && INLINE.test(line) && (table === '' || table === 'mcp_servers'))
      throw new Error(
        `Codex's config.toml sets mcp_servers.${AGENT_MCP_SERVER} inline, which Visor leaves alone. Remove that entry and connect again.`,
      );

    if (!own) kept.push(line);
  }

  return kept.join('\n').trimEnd();
};

/** Codex's own `mcp add` takes no header, so the entry is written beside whatever the file holds. */
const connectCodex = async ({ endpoint, token }: Connection, codexHome: string) => {
  const file = join(codexHome, 'config.toml');
  const rest = withoutOwnTables((await readOptional(file)) ?? '');

  const entry = [
    `[${OWN_TABLE}]`,
    `url = ${JSON.stringify(endpoint)}`,
    `http_headers = { Authorization = ${JSON.stringify(bearer(token))} }`,
  ].join('\n');

  await replaceFile(file, `${rest ? `${rest}\n\n` : ''}${entry}\n`);

  return file;
};

const PiConfigSchema = z.looseObject({
  mcpServers: z.optional(z.record(z.string(), z.unknown())),
});

const connectPi = async ({ endpoint, token }: Connection, folder: string) => {
  const file = join(folder, 'mcp.json');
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
    [AGENT_MCP_SERVER]: { url: endpoint, headers: { Authorization: bearer(token) } },
  };

  await replaceFile(file, `${JSON.stringify({ ...config, mcpServers: servers }, null, 2)}\n`);

  return file;
};

/**
 * Lets one harness in: a client named for it with a token of its own, and that harness's MCP entry
 * for Visor's endpoint with the token in its Authorization header. Connecting again replaces both.
 */
export const connectHarness = async (
  harness: HarnessId,
  tier: string | undefined,
  { backend, claude = 'claude', codexHome, piFolder }: ConnectDependencies,
) => {
  const name = HARNESSES[harness];

  // A client by this name is the one an earlier connect made, and its token is in no file now.
  await backend(['token', 'revoke', name]).catch(() => undefined);

  const connection = ConnectionSchema.parse(
    JSON.parse(
      await backend(['token', 'create', name, ...(tier ? ['--tier', tier] : []), '--json']),
    ),
  );

  try {
    if (harness === 'claude') return { name, where: await connectClaude(connection, claude) };

    if (harness === 'codex')
      return {
        name,
        where: await connectCodex(
          connection,
          codexHome ?? process.env.CODEX_HOME ?? join(homedir(), '.codex'),
        ),
      };

    return { name, where: await connectPi(connection, piFolder ?? getAgentDir()) };
  } catch (error) {
    // A token no harness holds would only be one more way in.
    await backend(['token', 'revoke', name]).catch(() => undefined);

    throw error;
  }
};
