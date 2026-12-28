import { connectHarness } from './connect';

export const ENDPOINT = 'http://127.0.0.1:4310/api/mcp';

export const fakeBackend = () => {
  const clients = new Map<string, string>();
  const tiers = new Map<string, string>();
  let made = 0;

  const run = async ([, action, name = '', ...rest]: string[]) => {
    if (action === 'list') {
      return JSON.stringify({
        clients: [...clients.keys()].map((held) => ({
          id: held,
          name: held,
          tier: tiers.get(held),
          createdAt: 1,
        })),
      });
    }

    if (action === 'revoke') {
      if (!clients.delete(name)) throw new Error(`No MCP client is named ${name}.`);

      return '';
    }

    const token = `vmcp_token-${++made}`;

    const tier = rest[0] === '--tier' ? rest[1] : 'act';

    clients.set(name, token);
    tiers.set(name, tier ?? 'act');

    return JSON.stringify({
      client: { id: String(made), name, tier, createdAt: 1 },
      token,
      endpoint: ENDPOINT,
    });
  };

  return { run, clients, tiers };
};

if (import.meta.main) {
  const { run, clients } = fakeBackend();

  const outcome = await connectHarness('claude', process.argv[2], { backend: run }).then(
    (connected) => ({ connected }),
    (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
  );

  process.stdout.write(JSON.stringify({ ...outcome, clients: Object.fromEntries(clients) }));
}
