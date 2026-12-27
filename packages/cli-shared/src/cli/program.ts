import type { AppDefinition } from '@visor/cli-shared/app/definition';
import type { View } from '@visor/cli-shared/app/view';
import { rebuildAfterInstall, runFresh } from '@visor/cli-shared/features/env-tools/fresh';
import { buildRepo } from '@visor/cli-shared/features/github/api';
import {
  executeWorktreeCreate,
  getWorktreePaths,
  listWorktrees,
} from '@visor/cli-shared/features/worktrees/git';
import {
  managedClient,
  providerMaintenance,
  selectProvider,
} from '@visor/cli-shared/managed/client';
import type { ManagedClient } from '@visor/cli-shared/managed/client';
import {
  filterByPortRange,
  getRunningProcesses,
  killProcess,
} from '@visor/cli-shared/process/process';
import { colors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { parsePortRange } from '@visor/shared/network';
import { docsUrl } from '@visor/shared/site';
import { defineCommand, runMain, showUsage } from 'citty';
import type { ArgsDef, CommandDef, SubCommandsDef } from 'citty';

import { errorMessage } from '../error-message';
import { completionScript } from './completion';
import type { CliConfig } from './config';
import { ConfigError, configErrorHint, editConfig } from './config';
import { FORWARDED_COMMANDS } from './forwarded';
import { formatDuration, loadHistory } from './history';
import { fail, succeed } from './output';
import { resolveValue } from './resolve';
import { formatProcess, printStatus } from './status';
import type { VisorCli } from './visor';
import { openWorkspace } from './workspace';
import { parseWorktreeArgs } from './worktree-args';

export type CommandContext<Config extends CliConfig> = {
  definition: AppDefinition;
  /** Loaded on first use, so `config` and `completions` still work while the config file is broken. */
  config: () => Config;
  tryConfig: () => Config | null;
  managed: ManagedClient;
  openView: (view?: View) => Promise<never>;
};

/** Exits with the command's code; background handles such as a pending browser open must not keep it alive. */
export const exitWith = (code: number): never => process.exit(code);

const canDraw = () => process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== 'dumb';

const view = <Config extends CliConfig>(
  context: CommandContext<Config>,
  description: string,
  target: View,
) => defineCommand({ meta: { description }, run: () => context.openView(target) });

const createWorktree = async <Config extends CliConfig>(
  { definition, config }: CommandContext<Config>,
  positionals: string[],
  profile?: string,
) => {
  const parsed = parseWorktreeArgs(positionals);

  if (typeof parsed === 'string') return fail(parsed);

  const { repo, worktreesRoot } = getWorktreePaths(config());

  const result = await executeWorktreeCreate({
    repo,
    worktreesRoot,
    name: parsed.name,
    selectedRef: parsed.ref,
    scope: parsed.scope,
    postInstall: rebuildAfterInstall(definition.maintenance),
  });

  if (!result.success || !result.targetPath) {
    return fail(result.error ?? 'Worktree creation failed');
  }

  await openWorkspace(
    result.targetPath,
    profile ? definition.worktree?.startCommand?.(profile) : undefined,
  );

  return succeed(`Worktree created: ${result.targetPath}, named ${result.host}`);
};

const removeWorktreeCommand = <Config extends CliConfig>(context: CommandContext<Config>) =>
  defineCommand({
    meta: { description: 'Remove a worktree (opens the TUI without a name)' },
    args: { name: { type: 'positional', required: false, description: 'Worktree name' } },
    async run({ args }) {
      if (!args.name) return context.openView({ name: 'worktrees' });

      const { repo, worktreesRoot } = getWorktreePaths(context.config());

      const selected = (await listWorktrees(repo, worktreesRoot)).find(
        (worktree) => worktree.name === args.name,
      );

      if (!selected) return exitWith(fail(`No worktree named ${args.name} in ${worktreesRoot}`));

      const { removeWithServices } = await import('@visor/cli-shared/features/worktrees/runs');

      const code = await removeWithServices(context.managed, {
        repo,
        worktree: selected,
        force: false,
        withBranch: false,
      }).then(succeed, (error: unknown) => fail(errorMessage(error)));

      return exitWith(code);
    },
  });

const worktreeCommands = <Config extends CliConfig>(context: CommandContext<Config>) => {
  const { worktree = {} } = context.definition;

  const autoStart: ArgsDef = worktree.autoStartProfile
    ? {
        'auto-start': {
          type: 'boolean',
          description: `Start the ${worktree.autoStartProfile} profile in the new worktree`,
        },
      }
    : {};

  return {
    create: defineCommand({
      meta: { description: 'Create a worktree (opens the TUI without arguments)' },
      args: {
        scope: {
          type: 'positional',
          required: false,
          valueHint: 'local|origin',
          description: 'Branch source',
        },
        ref: { type: 'positional', required: false, description: 'Base ref or existing branch' },
        name: {
          type: 'positional',
          required: false,
          description: 'Worktree name (defaults to the ref)',
        },
        ...autoStart,
      },
      async run({ args }) {
        const profile = args['auto-start'] ? worktree.autoStartProfile : undefined;

        const positionals = [args.scope, args.ref, args.name].filter((value): value is string =>
          Boolean(value),
        );

        if (positionals.length === 0) {
          return context.openView({ name: 'worktrees', create: { autoStartProfile: profile } });
        }

        return exitWith(await createWorktree(context, positionals, profile));
      },
    }),
    remove: removeWorktreeCommand(context),
  };
};

const runningProcesses = async (matchers: string[]) => {
  try {
    return await getRunningProcesses(matchers);
  } catch (error) {
    exitWith(fail(errorMessage(error)));

    return [];
  }
};

const killCommand = <Config extends CliConfig>(context: CommandContext<Config>) =>
  defineCommand({
    meta: {
      description: 'Kill the dev server on a port, or all of them (pick interactively without one)',
    },
    args: { port: { type: 'positional', required: false, description: 'A port, or all' } },
    async run({ args }) {
      if (!args.port) return context.openView({ name: 'tools' });

      const port = Number(args.port);

      if (args.port !== 'all' && !Number.isInteger(port)) {
        return exitWith(fail(`Invalid port: ${args.port}`));
      }

      const processes = await runningProcesses(context.config().process_matchers);

      const targets =
        args.port === 'all' ? processes : processes.filter((process) => process.port === port);

      if (targets.length === 0) {
        return exitWith(
          fail(args.port === 'all' ? 'No dev servers running' : `Nothing on port ${port}`),
        );
      }

      const results = await Promise.all(
        targets.map(async (process) => ({ process, result: await killProcess(process.pid) })),
      );

      for (const { process, result } of results) {
        if (result.ok) succeed(`Killed port ${process.port} (PID: ${process.pid})`);
        else fail(`Failed to kill port ${process.port} (PID: ${process.pid})`);
      }

      return exitWith(results.every(({ result }) => result.ok) ? 0 : 1);
    },
  });

const RANGE_ARGS = {
  range: {
    type: 'positional',
    required: false,
    valueHint: 'min-max',
    description: 'Only ports in this range',
  },
} as const;

const portRangeArg = (range: string | undefined) => (range ? parsePortRange(range) : undefined);

const invalidPortRange = (range: string | undefined) =>
  fail(`Invalid port range: ${range}. Expected MIN-MAX between 1 and 65535.`);

const portsCommand = <Config extends CliConfig>(context: CommandContext<Config>) =>
  defineCommand({
    meta: { description: 'List dev servers and their ports' },
    args: RANGE_ARGS,
    async run({ args }) {
      const range = portRangeArg(args.range);

      if (range === null) return exitWith(invalidPortRange(args.range));

      const all = await runningProcesses(context.config().process_matchers);
      const processes = range ? filterByPortRange(all, range) : all;

      if (processes.length === 0) {
        console.log(`No dev servers running${args.range ? ` in range ${args.range}` : ''}`);
      }

      for (const process of processes) console.log(formatProcess(process));

      return exitWith(0);
    },
  });

const statusCommand = <Config extends CliConfig>(
  options: VisorCli<Config>,
  context: CommandContext<Config>,
) =>
  defineCommand({
    meta: { description: 'Show dev servers, setup files, env files and tool checks' },
    args: RANGE_ARGS,
    async run({ args }) {
      const range = portRangeArg(args.range);

      if (range === null) return exitWith(invalidPortRange(args.range));

      const config = context.config();

      await printStatus({
        processMatchers: config.process_matchers,
        portRange: range,
        ...options.status(config, process.cwd()),
        diagnostics: (await context.definition.maintenance?.(process.cwd()))?.diagnostics,
      });

      return exitWith(0);
    },
  });

const sharedCommands = <Config extends CliConfig>(
  options: VisorCli<Config>,
  context: CommandContext<Config>,
): SubCommandsDef => ({
  menu: defineCommand({
    meta: { description: 'Open the interactive menu (the default)' },
    run: () => context.openView(),
  }),
  chat: async () => (await import('../chat/start/cli')).chatCommand(context),
  wt: defineCommand({
    meta: { description: 'Create or remove worktrees' },
    subCommands: worktreeCommands(context),
  }),
  kill: killCommand(context),
  ports: portsCommand(context),
  fresh: defineCommand({
    meta: { description: 'Remove node_modules and build output, reset Nx, then reinstall' },
    run: async () => {
      const cwd = process.cwd();
      const maintenance = await context.definition.maintenance?.(cwd);

      return exitWith(await runFresh(cwd, maintenance));
    },
  }),
  status: statusCommand(options, context),
  skill: async () => (await import('../features/skills/cli')).skillCommand(options),
  proxy: async () => (await import('../managed/proxy/proxy-cli')).proxyCommand(context),
  usage: view(context, 'Show AI provider usage', { name: 'ai-usage' }),
  upgrade: view(context, 'Upgrade a package', { name: 'tools', open: 'upgrade' }),
  gh: defineCommand({
    meta: { description: 'Open GitHub, or a pull request by number' },
    args: { pr: { type: 'positional', required: false, description: 'Pull request number' } },
    run: async ({ args }) => {
      if (!args.pr || !/^\d+$/.test(args.pr)) {
        return context.openView({ name: 'github' });
      }

      const repo = await buildRepo(context.definition.githubRepo);

      if (!repo.ok) return exitWith(fail(`No GitHub repository here: ${repo.error}`));

      return context.openView({
        name: 'github-pr-detail',
        repo: repo.data,
        prNumber: Number(args.pr),
      });
    },
  }),
  config: defineCommand({
    meta: { description: 'Edit the config file' },
    run: async () => exitWith(await editConfig(options.id, options.loadConfig)),
  }),
  timeline: timelineCommand(options.id),
});

const timelineCommand = (cli: string) =>
  defineCommand({
    meta: { description: 'Show recent command history' },
    run() {
      const recent = loadHistory(cli).slice(-20);

      if (recent.length === 0) console.log(colors.secondary('No command history found.'));
      else console.log(colors.text(`\n${icons.clock} Command History (last ${recent.length}):\n`));

      for (const entry of recent) {
        const time = new Date(entry.timestamp).toLocaleTimeString('en-US', { hour12: false });

        const status =
          entry.exitCode === undefined
            ? ''
            : entry.exitCode === 0
              ? colors.success(icons.success)
              : colors.error(icons.error);

        const duration = entry.duration === undefined ? '' : formatDuration(entry.duration);

        console.log(
          `  ${colors.muted(time)}  ${colors.text(entry.command.padEnd(35))}  ${colors.muted(duration.padStart(8))}  ${status}`,
        );
      }

      return exitWith(0);
    },
  });

// citty prints usage from each command's own name, so name every command after its key.
const named = (commands: SubCommandsDef): SubCommandsDef =>
  Object.fromEntries(
    Object.entries(commands).map(([name, value]) => [
      name,
      async () => {
        const command = await resolveValue(value);
        const subCommands = command.subCommands && (await resolveValue(command.subCommands));

        return {
          ...command,
          meta: { ...(command.meta && (await resolveValue(command.meta))), name },
          ...(subCommands && { subCommands: named(subCommands) }),
        };
      },
    ]),
  );

const commandContext = <Config extends CliConfig>(
  options: VisorCli<Config>,
  definition: AppDefinition,
) => {
  let config: Config | undefined;

  const managed = managedClient({ select: selectProvider(options.providers) });

  const context: CommandContext<Config> = {
    definition,
    managed,
    config: () => {
      try {
        config ??= options.loadConfig();
      } catch (error) {
        if (!(error instanceof ConfigError)) throw error;

        return exitWith(fail(error.message, configErrorHint()));
      }

      return config;
    },
    tryConfig: () => {
      try {
        config ??= options.loadConfig();

        return config;
      } catch (error) {
        if (error instanceof ConfigError) return null;

        throw error;
      }
    },
    openView: async (initialView) => {
      if (!canDraw()) {
        return exitWith(
          fail('Open visor in a terminal window. Commands that print are in visor --help.'),
        );
      }

      const { renderApp } = await import('@visor/cli-shared/app/render');

      const run = await renderApp(definition, context.config(), managed, initialView);

      const code = run ? await run() : 0;

      return exitWith(code);
    },
  };

  return context;
};

// The dispatcher runs these before citty parses anything; they're here for the help and completions.
const forwardedCommands = () =>
  Object.fromEntries(
    Object.entries(FORWARDED_COMMANDS).map(([name, { description, run }]) => [
      name,
      defineCommand({
        meta: { description: `${description} (see visor ${name} --help)` },
        run: async ({ rawArgs }) => exitWith(await run(rawArgs)),
      }),
    ]),
  );

const allCommands = async <Config extends CliConfig>(options: VisorCli<Config>) => {
  const definition = {
    ...(await options.definition()),
    maintenance: providerMaintenance(options.providers),
  };

  const context = commandContext(options, definition);

  const subCommands = named({
    ...(await options.commands?.(context)),
    ...sharedCommands(options, context),
    ...forwardedCommands(),
  });

  return {
    ...subCommands,
    completions: defineCommand({
      meta: { description: 'Print the zsh completion script' },
      async run() {
        process.stdout.write(await completionScript('visor', subCommands));

        return exitWith(0);
      },
    }),
  };
};

const showHelp: typeof showUsage = async (command, parent) => {
  await showUsage(command, parent);
  console.log(`Docs: ${docsUrl('settings/cli/')}`);
};

export const runProgram = async <Config extends CliConfig>(options: VisorCli<Config>) => {
  const main: CommandDef = defineCommand({
    meta: {
      name: 'visor',
      version: options.version,
      description: 'Visor development CLI',
    },
    // citty answers `--version` without resolving these.
    subCommands: () => allCommands(options),
    default: 'menu',
  });

  await runMain(main, { showUsage: showHelp });
};
