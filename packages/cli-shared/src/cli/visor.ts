import { CLI_CAPABILITIES_VERSION } from '@visor/shared/cli/cli-capabilities';
import type { CliCapabilitiesReply, CliCapability } from '@visor/shared/cli/cli-capabilities';
import type { SkillBundle } from '@visor/shared/skills/managed-skills';
import type { SubCommandsDef } from 'citty';

import type { AppDefinition } from '../app/definition';
import type { EnvCheckGroup } from '../features/env-tools/env-files';
import type { CliProviders } from '../managed/client';
import type { CliConfig } from './config';
import type { CommandContext } from './program';

/**
 * This visor as a command another shell can run: the compiled binary itself, or Bun on the entry it
 * runs from in a checkout. Never a `visor` found on PATH.
 */
export const visorCommand = () =>
  Bun.main.startsWith('/$bunfs/') ? [process.execPath] : [process.execPath, Bun.main];

export type VisorCli<Config extends CliConfig> = {
  id: string;
  name?: string;
  version: string;
  /** Its views bring the TUI, so only a command loads it, and Visor's requests and `--version` start quickly. */
  definition: () => Promise<AppDefinition>;
  loadConfig: () => Config;
  status: (config: Config, root: string) => { agentDirs: string[]; envFiles: EnvCheckGroup[] };
  commands?: (context: CommandContext<Config>) => Promise<SubCommandsDef>;
  skills?: () => Promise<readonly SkillBundle[]> | readonly SkillBundle[];
  providers: CliProviders;
  deployJson?: () => Promise<number>;
  capabilities?: CliCapability[];
};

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
      'skills',
      ...(cli.capabilities ?? []),
    ]),
  ],
});

export const runVisor = async <Config extends CliConfig>(cli: VisorCli<Config>) => {
  const args = process.argv.slice(2);
  const [command = ''] = args;

  // Machine interfaces for Visor keep their own argument handling and JSON output.
  if (args.length === 1 && (command === '--version' || command === '-v')) {
    process.stdout.write(`${cli.version}\n`);
  } else if (command === 'capabilities' && args.length === 1) {
    process.stdout.write(`${JSON.stringify(cliCapabilities(cli))}\n`);
  } else if (command === 'managed') {
    const [{ runManaged }, { selectProvider }] = await Promise.all([
      import('../managed/cli'),
      import('../managed/client'),
    ]);

    process.exitCode = await runManaged(selectProvider(cli.providers), args.slice(1));
  } else if (command === 'vm') {
    const { runVm } = await import('../vms/cli');

    process.exitCode = await runVm(args.slice(1));
  } else if (command === 'durable' || command === 'auth' || command === 'mcp') {
    const { forwardedCommand } = await import('./forwarded');
    const forwarded = forwardedCommand(command);

    if (forwarded) process.exitCode = await forwarded.run(args.slice(1));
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
