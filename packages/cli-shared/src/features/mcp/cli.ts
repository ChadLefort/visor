import { readDurableCli, runDurableCli } from '@visor/cli-shared/utils/durable-cli';
import { DEFAULT_MCP_TIER, MCP_TIER_INFO } from '@visor/shared/agent-mcp';
import { MCP_TIERS } from '@visor/shared/tool-catalog';
import { ExecaError } from 'execa';
import * as z from 'zod/mini';

import { connectHarness, HARNESSES, isHarness } from './connect';
import { probeToken } from './probe';

const USAGE = `Visor's tools for other agent harnesses, over MCP

Usage: visor mcp connect <${Object.keys(HARNESSES).join('|')}> [--tier ${MCP_TIERS.join('|')}]
       visor mcp token create NAME [--tier ${MCP_TIERS.join('|')}] [--json]
       visor mcp token list [--json]
       visor mcp token revoke NAME
       visor mcp status

  connect  Make a client for that harness and write its MCP entry for Visor, with the
           client's token in the Authorization header. Connecting again replaces both.
  token    Manage clients by hand: create prints a token once, for a harness you set up
           yourself. revoke stops a client's token at once.
  status   Say where the endpoint is, whether it answers, and which clients exist. With a
           client's token in VISOR_MCP_TOKEN, also whether Visor takes it and how many
           tools it gets.

Tiers (the default is ${DEFAULT_MCP_TIER}):
${MCP_TIERS.map((tier) => `  ${tier.padEnd(11)}${MCP_TIER_INFO[tier].description}`).join('\n')}
`;

// What the backend CLI said on its way out, which is the reason; execa's own message is the command.
const backendFailure = (error: unknown) =>
  (error instanceof ExecaError && String(error.stderr).trim()) ||
  (error instanceof Error ? error.message : 'The Visor backend command failed.');

const connect = async ([harness, ...rest]: string[]) => {
  const tier = rest[0] === '--tier' && rest.length === 2 ? rest[1] : undefined;

  if (!isHarness(harness) || (rest.length > 0 && !tier)) {
    process.stderr.write(USAGE);

    return 1;
  }

  try {
    const { name, where } = await connectHarness(harness, tier, {
      backend: (args) =>
        readDurableCli(['mcp', ...args]).catch((error: unknown) => {
          throw new Error(backendFailure(error));
        }),
    });

    process.stdout.write(`${name} may now use Visor's tools. Its entry is in ${where}.\n`);

    return 0;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Connecting failed.'}\n`);

    return 1;
  }
};

const StatusSchema = z.object({ endpoint: z.url() });

const status = async () => {
  const code = await runDurableCli(['mcp', 'status']);
  const token = process.env.VISOR_MCP_TOKEN;

  if (code !== 0 || !token) return code;

  try {
    const { endpoint } = StatusSchema.parse(
      JSON.parse(await readDurableCli(['mcp', 'status', '--json'])),
    );

    const tools = await probeToken(endpoint, token);

    process.stdout.write(
      tools === undefined
        ? "The token in VISOR_MCP_TOKEN is refused: it was revoked, or is not one of this Visor's.\n"
        : `The token in VISOR_MCP_TOKEN is taken, and gets ${tools} tools.\n`,
    );

    return tools === undefined ? 1 : 0;
  } catch (error) {
    process.stderr.write(`${backendFailure(error)}\n`);

    return 1;
  }
};

/** `visor mcp`: connect is the CLI's own; the rest is the backend's, which owns the clients. */
export const runMcp = async (args: string[]) => {
  if (args.length === 0 || args.includes('--help')) {
    process.stdout.write(USAGE);

    return 0;
  }

  if (args[0] === 'connect') return connect(args.slice(1));

  return args.length === 1 && args[0] === 'status' ? status() : runDurableCli(['mcp', ...args]);
};
