import { isDeepStrictEqual } from 'node:util';

import { AGENT_MCP_SERVER } from '@visor/shared/tools/agent-mcp';
import * as z from 'zod/mini';

import { withAuthorization, without } from './entry';

const ConfigSchema = z.looseObject({
  mcp_servers: z.optional(
    z.looseObject({
      [AGENT_MCP_SERVER]: z.optional(
        z.looseObject({
          url: z.optional(z.string()),
          http_headers: z.optional(z.record(z.string(), z.string())),
        }),
      ),
    }),
  ),
});

const OWN_TABLE = ['mcp_servers', AGENT_MCP_SERVER];

const CONNECTION_KEYS = [
  'url',
  'http_headers',
  'bearer_token_env_var',
  'tool_timeout_sec',
  'enabled',
];

const parseToml = (text: string): unknown => {
  try {
    return Bun.TOML.parse(text);
  } catch {
    return undefined;
  }
};

const pathIn = (value: unknown): string[] => {
  const [entry] = typeof value === 'object' && value ? Object.entries(value) : [];

  return entry && !Array.isArray(value) ? [entry[0], ...pathIn(entry[1])] : [];
};

const keyPath = (statement: string) => {
  for (let at = statement.indexOf('='); at !== -1; at = statement.indexOf('=', at + 1)) {
    const parsed = parseToml(`${statement.slice(0, at)}= 0`);

    if (parsed) return pathIn(parsed);
  }

  return [];
};

type Statement = { text: string; header: boolean; path: string[] };

const statementsOf = (text: string) => {
  const statements: Statement[] = [];
  let table: string[] = [];
  let lines: string[] = [];

  for (const line of text.split('\n')) {
    lines.push(line);

    const statement = lines.join('\n');
    const parsed = parseToml(`${statement}\n`);

    if (!parsed) continue;

    lines = [];

    const header = statement.trimStart().startsWith('[');
    const key = header ? pathIn(parsed) : keyPath(statement);

    if (header) table = key;

    statements.push({
      text: statement,
      header,
      path: header || !key.length ? key : [...table, ...key],
    });
  }

  return statements;
};

const startsWith = (path: readonly string[], start: readonly string[]) =>
  start.every((part, index) => path[index] === part);

const inline = (record: Record<string, string>) =>
  `{ ${Object.entries(record)
    .map(([key, value]) => `${JSON.stringify(key)} = ${JSON.stringify(value)}`)
    .join(', ')} }`;

type Connection = { url: string; authorization: string; toolSeconds: number };

const readConfig = (text: string) => {
  const config = ConfigSchema.safeParse(parseToml(text));

  if (config.success) return config.data;

  throw new Error("Codex's config.toml can't be read as it is, so Visor left it alone.");
};

const withLines = (statements: Statement[], lines: string[]) => {
  const own = statements.findIndex(
    ({ header, path }) => header && isDeepStrictEqual(path, OWN_TABLE),
  );

  const texts = statements.map(({ text }) => text);

  if (own !== -1) return texts.toSpliced(own + 1, 0, ...lines).join('\n');

  const rest = texts.join('\n').trimEnd();

  return `${rest ? `${rest}\n\n` : ''}${[`[${OWN_TABLE.join('.')}]`, ...lines].join('\n')}\n`;
};

export const codexConfigWith = (text: string, { url, authorization, toolSeconds }: Connection) => {
  const config = readConfig(text);
  const found = config.mcp_servers?.[AGENT_MCP_SERVER];
  // oxlint-disable-next-line visor/comments -- Codex refuses its whole config when an entry has a command and an address
  const entry = found?.url === undefined ? undefined : found;
  const headers = withAuthorization(entry?.http_headers, authorization);

  const kept = statementsOf(text).filter(
    ({ path }) =>
      !startsWith(path, OWN_TABLE) ||
      (entry && !CONNECTION_KEYS.includes(path[OWN_TABLE.length] ?? '')),
  );

  const next = withLines(kept, [
    `url = ${JSON.stringify(url)}`,
    `http_headers = ${inline(headers)}`,
    `tool_timeout_sec = ${toolSeconds}`,
  ]);

  const visor = {
    ...without(entry ?? {}, CONNECTION_KEYS),
    url,
    http_headers: headers,
    tool_timeout_sec: toolSeconds,
  };

  const expected = {
    ...config,
    mcp_servers: { ...config.mcp_servers, [AGENT_MCP_SERVER]: visor },
  };

  if (!isDeepStrictEqual(parseToml(next), expected)) {
    throw new Error(
      `Codex's config.toml sets mcp_servers or mcp_servers.${AGENT_MCP_SERVER} inline, which Visor leaves alone. Give each server a table of its own and connect again.`,
    );
  }

  return next;
};
