import { connectHarness } from './connect';

export const ENDPOINT = 'http://127.0.0.1:4310/api/mcp';

export const fakeBackend = () => {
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

if (import.meta.main) {
  const { run, clients } = fakeBackend();

  const outcome = await connectHarness('claude', process.argv[2], { backend: run }).then(
    (connected) => ({ connected }),
    (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
  );

  process.stdout.write(JSON.stringify({ ...outcome, clients: Object.fromEntries(clients) }));
}
