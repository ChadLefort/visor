import { AGENT_MCP_TOKEN_ENV, AGENT_MCP_URL_ENV } from '@visor/shared/agent-mcp';

type BridgeOptions = {
  url: string;
  token: string;
  input: AsyncIterable<Uint8Array>;
  write: (line: string) => void;
  fetch?: typeof fetch;
};

const idOf = (line: string): unknown => {
  try {
    const message: unknown = JSON.parse(line);

    return typeof message === 'object' && message !== null && 'id' in message
      ? message.id
      : undefined;
  } catch {
    return undefined;
  }
};

const failure = (id: unknown, message: string) =>
  JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message } });

/**
 * Relays an MCP client's JSON-RPC lines to Visor's endpoint and writes its answers back. ACP agents
 * start their MCP servers over stdio, so this stands between them and the backend's HTTP one.
 */
export const relayMcp = async ({
  url,
  token,
  input,
  write,
  fetch: send = fetch,
}: BridgeOptions) => {
  const pending = new Set<Promise<void>>();

  const relay = async (line: string) => {
    const id = idOf(line);

    try {
      const response = await send(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: line,
      });

      // A notification has no answer.
      if (response.status === 202) return;

      if (!response.ok) throw new Error(`Visor answered ${response.status}.`);

      write(await response.text());
    } catch (error) {
      if (id !== undefined)
        write(failure(id, error instanceof Error ? error.message : "Visor didn't answer."));
    }
  };

  const decoder = new TextDecoder();
  let buffered = '';

  const take = (text: string) => {
    buffered += text;

    const lines = buffered.split('\n');

    buffered = lines.pop() ?? '';

    for (const line of lines.filter((item) => item.trim())) {
      const call = relay(line).finally(() => pending.delete(call));

      pending.add(call);
    }
  };

  for await (const chunk of input) take(decoder.decode(chunk, { stream: true }));

  take(`${decoder.decode()}\n`);
  await Promise.all(pending);
};

/** `visor mcp-bridge`: the endpoint and token come from the environment the agent started it with. */
export const runMcpBridge = async (env: NodeJS.ProcessEnv = process.env) => {
  const url = env[AGENT_MCP_URL_ENV];
  const token = env[AGENT_MCP_TOKEN_ENV];

  if (!url || !token) {
    process.stderr.write(`${AGENT_MCP_URL_ENV} and ${AGENT_MCP_TOKEN_ENV} are required.\n`);

    return 1;
  }

  await relayMcp({
    url,
    token,
    input: Bun.stdin.stream(),
    write: (line) => process.stdout.write(`${line.trim()}\n`),
  });

  return 0;
};
