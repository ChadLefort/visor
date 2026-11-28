import {
  CLI_CAPABILITIES_VERSION,
  type CliCapabilitiesReply,
  type CliCapability,
} from '@visor/shared/cli-capabilities';
import type { SubCommandsDef } from 'citty';

import type { AppDefinition } from '../app/definition';
import type { EnvCheckGroup } from '../features/env-tools/env-files';
import { type CliProviders, selectProvider } from '../managed/client';
import type { CliConfig } from '../types/config';
import { runDurableCli } from '../utils/durable-cli';
import type { CommandContext } from './program';

/**
 * This visor as a command another shell can run: the compiled binary itself, or Bun on the entry it
 * runs from in a checkout. Never a `visor` found on PATH.
 */
export const visorCommand = () =>
  Bun.main.startsWith('/$bunfs/') ? [process.execPath] : [process.execPath, Bun.main];

/** What makes one build of visor, which its entry point hands to runVisor. */
export type VisorCli<Config extends CliConfig> = {
  /** Its id, which also names its state folder. */
  id: string;
  /** What Visor calls it in Settings, like "Visor": one short line of plain text. */
  name?: string;
  /** visor's package version, which every build shares. */
  version: string;
  /** Its views bring the TUI, so only a command loads it, and Visor's requests and `--version` start quickly. */
  definition: () => Promise<AppDefinition>;
  loadConfig: () => Config;
  /** What `status` checks beyond the shared sections. */
  status: (config: Config, root: string) => { agentDirs: string[]; envFiles: EnvCheckGroup[] };
  /** Commands only this build has. */
  commands?: (context: CommandContext<Config>) => Promise<SubCommandsDef>;
  providers: CliProviders;
  deployJson?: () => Promise<number>;
  /** What else it offers Visor; `workspaces`, `deploy` and `environment-check` follow from the rest. */
  capabilities?: CliCapability[];
};

/**
 * What `visor capabilities` answers: every build manages workspaces and checks env files in
 * `status`, and deploys when it can.
 */
const cliCapabilities = <Config extends CliConfig>(
  cli: VisorCli<Config>,
): CliCapabilitiesReply => ({
  version: CLI_CAPABILITIES_VERSION,
  cli: { id: cli.id, version: cli.version, ...(cli.name ? { name: cli.name } : {}) },
  capabilities: [
    ...new Set<CliCapability>([
      'workspaces',
      ...(cli.deployJson ? (['deploy'] as const) : []),
      'environment-check',
      ...(cli.capabilities ?? []),
    ]),
  ],
});

/** Runs one build of visor: Visor's machine interfaces, or the commands and TUI for a person. */
export const runVisor = async <Config extends CliConfig>(cli: VisorCli<Config>) => {
  const args = process.argv.slice(2);
  const [command = ''] = args;

  // Machine interfaces for Visor keep their own argument handling and JSON output.
  if (command === 'capabilities' && args.length === 1) {
    process.stdout.write(`${JSON.stringify(cliCapabilities(cli))}\n`);
  } else if (command === 'managed') {
    const { runManaged } = await import('../managed/cli');

    process.exitCode = await runManaged(selectProvider(cli.providers), args.slice(1));
  } else if (command === 'durable') {
    process.exitCode = await runDurableCli(args.slice(1));
  } else if (command === 'mcp') {
    const { runMcp } = await import('../features/mcp/cli');

    process.exitCode = await runMcp(args.slice(1));
  } else if (command === 'auth') {
    process.exitCode = await runDurableCli(['auth', ...args.slice(1)]);
  } else if (command === 'deploy-json' && cli.deployJson) {
    process.exitCode = await cli.deployJson();
  } else if (args.includes('--ai-usage-json')) {
    const { runUsageJson } = await import('../features/ai-usage/json-cli');

    process.exitCode = await runUsageJson(() => cli.loadConfig().ai_usage);
  } else {
    const { runProgram } = await import('./program');

    await runProgram(cli);
  }
};
