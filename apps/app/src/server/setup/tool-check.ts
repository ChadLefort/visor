import { existsSync } from 'node:fs';
import { lstat, mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';

import type { AppManifest } from '@visor/shared/app-manifest';
import type { SetupTool, ToolCheck } from '@visor/shared/setup';

import { cliExecutable, namedCli } from '~/server/cli/executable';
import { capture } from '~/server/processes/capture';
import { homeDirectory } from '~/server/runtime/home';

import { userBinFolder } from './search-path';

/** Runs a command and says whether it worked, with its first line of output. */
export type ToolRunner = (
  command: string,
  args: string[],
) => Promise<{ ok: boolean; output: string }>;

const runTool: ToolRunner = async (command, args) => {
  try {
    const { ok, stdout, stderr } = await capture([command, ...args], {
      env: process.env,
      timeout: 10_000,
      maxBuffer: 65_536,
    });

    return { ok, output: ok ? `${stdout}${stderr}` : stdout };
  } catch {
    // An unavailable tool is reported as a failed installation check.

    return { ok: false, output: '' };
  }
};

type ToolSpec = {
  version: string[];
  signIn?: string[];
  install: string;
  login?: string;
  /** What runs it, when that isn't its name. */
  command?: (setup: ToolSetup) => string | Error;
  /** Every release carries it, for the owner's terminal. */
  carried?: boolean;
};

// An unusable VISOR_CLI_PATH is what setup reports, rather than a visor it didn't name.
const setupCli = ({ bundled, ownCli }: ToolSetup) => {
  try {
    return cliExecutable(undefined, bundled, ownCli);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
};

const TOOLS: Record<SetupTool, ToolSpec> = {
  git: { version: ['--version'], install: 'xcode-select --install' },
  gh: {
    version: ['--version'],
    signIn: ['auth', 'status', '--active'],
    install: 'brew install gh',
    login: 'gh auth login --web',
  },
  jira: {
    version: ['version'],
    signIn: ['me'],
    install: 'brew install ankitpokhrel/jira-cli/jira-cli',
    login: 'jira init',
  },
  visor: {
    version: ['--version'],
    install: 'Comes with Visor. In a checkout, run bun run cli:build.',
    command: setupCli,
    carried: true,
  },
};

// Linux has no Xcode and rarely Homebrew, so these come from the system's packages instead.
const LINUX_INSTALL: Partial<Record<SetupTool, string>> = {
  git: "Install git with your system's package manager.",
  gh: 'Install gh from cli.github.com/packages.',
  jira: 'Install jira-cli from github.com/ankitpokhrel/jira-cli/releases.',
};

type ToolSetup = {
  /** The build's manifest. Every release carries visor for the owner's terminal; a checkout has none. */
  manifest?: AppManifest;
  run?: ToolRunner;
  /** The app's folder of bundled CLIs, last on the backend's PATH. */
  bundled?: string;
  /** The owner's own visor, VISOR_CLI_PATH, which Visor runs in place of the bundled one. */
  ownCli?: string;
  executables?: Partial<Record<SetupTool, string>>;
  platform?: NodeJS.Platform;
};

const firstLine = (output: string) => output.trim().split('\n')[0]?.slice(0, 120);

const carried = (manifest: AppManifest | undefined, tool: SetupTool) =>
  Boolean(TOOLS[tool].carried) && manifest !== undefined;

const fromApp = (tool: SetupTool, setup: ToolSetup, executable?: string) =>
  Boolean(
    setup.bundled &&
    carried(setup.manifest, tool) &&
    !executable &&
    !setup.ownCli &&
    existsSync(join(setup.bundled, tool)),
  );

const check = async (tool: SetupTool, setup: ToolSetup): Promise<ToolCheck> => {
  const spec = TOOLS[tool];
  const run = setup.run ?? runTool;
  // Tests inject stand-ins so setup never executes an installed CLI.
  const executable = setup.executables?.[tool];

  const command = executable ?? spec.command?.(setup) ?? tool;

  if (command instanceof Error) return { tool, installed: false, fix: command.message };

  const version = await run(command, spec.version);

  if (!version.ok) {
    const linux = (setup.platform ?? process.platform) === 'linux' && LINUX_INSTALL[tool];

    return { tool, installed: false, fix: linux || spec.install };
  }

  const bundled = fromApp(tool, setup, executable) ? { bundled: true, linkable: true } : {};

  if (!spec.signIn)
    return { tool, installed: true, version: firstLine(version.output), ...bundled };

  const signedIn = (await run(command, spec.signIn)).ok;

  return {
    tool,
    installed: true,
    signedIn,
    version: firstLine(version.output),
    ...(signedIn ? {} : { fix: spec.login }),
  };
};

/** Each tool Visor works through, whether it is installed and, where it has one, signed in. */
export const checkTools = ({ ownCli = namedCli(), ...setup }: ToolSetup = {}) =>
  Promise.all((Object.keys(TOOLS) as SetupTool[]).map((tool) => check(tool, { ...setup, ownCli })));

const MARK = '__VISOR_PATH__';

/** The PATH a new Terminal window gets, read from the owner's login shell. */
export const shellPath = async (run: ToolRunner = runTool, shell = process.env.SHELL) => {
  const { output } = await run(shell || '/bin/zsh', ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`]);

  return new RegExp(`${MARK}(.*?)${MARK}`).exec(output)?.[1];
};

// Where to add ~/.local/bin when the shell doesn't have it.
const profileFor = (shell = process.env.SHELL ?? '') => {
  if (shell.endsWith('/zsh')) return '~/.zshrc';

  if (shell.endsWith('/bash')) return '~/.bash_profile';

  return "your shell's profile";
};

type LinkOptions = { home?: string; readPath?: () => Promise<string | undefined> };

/**
 * Links a bundled CLI into ~/.local/bin, so it works in the owner's terminal too. A command
 * already there is theirs and stays. When Terminal's PATH lacks ~/.local/bin, says what to add.
 */
export const linkTool = async (
  tool: SetupTool,
  bundle: { tools?: string; manifest?: AppManifest },
  { home = homeDirectory(), readPath = () => shellPath() }: LinkOptions = {},
) => {
  const source = bundle.tools && join(bundle.tools, tool);

  if (!source || !carried(bundle.manifest, tool) || !existsSync(source))
    throw new Error(`This app doesn't offer ${tool} for Terminal.`);

  const folder = userBinFolder(home);
  const target = join(folder, tool);

  if (
    existsSync(target) ||
    (await lstat(target).catch(
      () =>
        /* An absent symlink is fine; creating the link still reports write failures. */ undefined,
    ))
  )
    throw new Error(`~/.local/bin/${tool} already exists.`);

  await mkdir(folder, { recursive: true });
  await symlink(source, target);

  const path = await readPath().catch(
    () => /* An unreadable shell PATH cannot confirm that the terminal link is on it. */ undefined,
  );

  if (path?.split(':').includes(folder)) return { path: target };

  return {
    path: target,
    addToPath: { line: 'export PATH="$HOME/.local/bin:$PATH"', profile: profileFor() },
  };
};
