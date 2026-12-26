import { existsSync } from 'node:fs';
import { lstat, mkdir, symlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import { objectKeys } from '@visor/shared/object-keys';
import type { SetupTool, ToolCheck } from '@visor/shared/setup/setup';

import { capture } from '~/lib/processes/capture';
import { cliExecutable, namedCli } from '~/server/cli/executable';
import { userBinDirectory, which } from '~/server/processes/search-path';
import { homeDirectory } from '~/server/runtime/home';

export type ToolRunner = (
  command: string,
  args: string[],
) => Promise<{ ok: boolean; output: string }>;

const runIn = async (env: NodeJS.ProcessEnv, command: string, args: string[]) => {
  try {
    const { ok, stdout, stderr } = await capture([command, ...args], {
      env,
      timeout: 10_000,
      maxBuffer: 65_536,
    });

    return { ok, output: ok ? `${stdout}${stderr}` : stdout };
  } catch {
    // An unavailable tool is reported as a failed installation check.

    return { ok: false, output: '' };
  }
};

const runTool: ToolRunner = async (command, args) => {
  const program = isAbsolute(command) ? command : which(command);

  return program ? runIn(process.env, program, args) : { ok: false, output: '' };
};

type ToolSpec = {
  version: string[];
  signIn?: string[][];
  install?: string;
  login?: string;
  command?: (setup: ToolSetup) => string | Error;
  carried?: boolean;
};

// An unusable VISOR_CLI_PATH is what setup reports, rather than a visor it didn't name.
const setupCli = ({ bundled, ownCli }: ToolSetup) => {
  try {
    return cliExecutable({ bundled, named: ownCli });
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
};

const TOOLS: Record<SetupTool, ToolSpec> = {
  git: { version: ['--version'], install: 'xcode-select --install' },
  gh: {
    version: ['--version'],
    // oxlint-disable-next-line visor/comments -- gh added --active in 2.57, and Ubuntu 24.04 and Debian 13 have older ones
    // Another account's expired sign-in fails the plain one, so it's only for a gh without --active.
    signIn: [
      ['auth', 'status', '--active'],
      ['auth', 'status'],
    ],
    install: 'brew install gh',
    login: 'gh auth login --web',
  },
  jira: {
    version: ['version'],
    signIn: [['me']],
    install: 'brew install ankitpokhrel/jira-cli/jira-cli',
    login: 'jira init',
  },
  visor: {
    version: ['--version'],
    command: setupCli,
    carried: true,
  },
};

type Packages = Partial<Record<SetupTool, string>>;

const LINUX_PACKAGES: { manager: string; install: string; packages: Packages }[] = [
  {
    manager: 'brew',
    install: 'brew install',
    packages: { gh: 'gh', jira: 'ankitpokhrel/jira-cli/jira-cli' },
  },
  // oxlint-disable-next-line visor/comments -- which gh versions Ubuntu and Debian package
  // No gh: Ubuntu 24.04 has 2.45 and Debian 13 has 2.46, and `auth status --active` came in 2.57.
  { manager: 'apt', install: 'sudo apt install', packages: { git: 'git' } },
  { manager: 'dnf', install: 'sudo dnf install', packages: { git: 'git', gh: 'gh' } },
  { manager: 'pacman', install: 'sudo pacman -S', packages: { git: 'git', gh: 'github-cli' } },
];

const NOTES: Record<SetupTool, string> = {
  git: "Install git with your system's package manager.",
  gh: 'Install gh from cli.github.com.',
  jira: 'Install jira-cli from github.com/ankitpokhrel/jira-cli/releases.',
  visor: 'Comes with Visor. In a checkout, run bun run cli:build.',
};

type ToolSetup = {
  manifest?: string;
  run?: ToolRunner;
  bundled?: string;
  ownCli?: string;
  platform?: NodeJS.Platform;
  hasCommand?: (name: string) => boolean;
};

const firstLine = (output: string) => output.trim().split('\n')[0]?.slice(0, 120);

const carried = (manifest: string | undefined, tool: SetupTool) =>
  Boolean(TOOLS[tool].carried) && manifest !== undefined;

const fromApp = (tool: SetupTool, setup: ToolSetup) =>
  Boolean(
    setup.bundled &&
    carried(setup.manifest, tool) &&
    !setup.ownCli &&
    existsSync(join(setup.bundled, tool)),
  );

const linuxInstall = (tool: SetupTool, hasCommand: (name: string) => boolean) => {
  const found = LINUX_PACKAGES.find(
    ({ manager, packages }) => packages[tool] && hasCommand(manager),
  );

  return found && `${found.install} ${found.packages[tool]}`;
};

const howToInstall = (tool: SetupTool, setup: ToolSetup) => {
  const { platform = process.platform, hasCommand = (name) => which(name) !== undefined } = setup;
  const fix = platform === 'linux' ? linuxInstall(tool, hasCommand) : TOOLS[tool].install;

  return fix ? { fix } : { note: NOTES[tool] };
};

const check = async (tool: SetupTool, setup: ToolSetup): Promise<ToolCheck> => {
  const spec = TOOLS[tool];
  const run = setup.run ?? runTool;
  const command = spec.command?.(setup) ?? tool;

  if (command instanceof Error) return { tool, installed: false, note: command.message };

  const version = await run(command, spec.version);

  if (!version.ok) return { tool, installed: false, ...howToInstall(tool, setup) };

  const bundled = fromApp(tool, setup)
    ? { bundled: true, linkable: !(await inTerminal(tool)) }
    : {};

  if (!spec.signIn) {
    return { tool, installed: true, version: firstLine(version.output), ...bundled };
  }

  let signedIn = false;

  for (const args of spec.signIn) signedIn ||= (await run(command, args)).ok;

  return {
    tool,
    installed: true,
    signedIn,
    version: firstLine(version.output),
    ...(signedIn ? {} : { fix: spec.login }),
  };
};

const BASE_PATH = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';

const MARK = '__VISOR_PATH__';

const shellPath = async () => {
  const shell = process.env.SHELL || '/bin/zsh';
  const { USER, LANG } = process.env;

  const { output } = await runIn(
    { HOME: homeDirectory(), USER, LANG, SHELL: shell, TERM: 'xterm-256color', PATH: BASE_PATH },
    shell,
    ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`],
  );

  return new RegExp(`${MARK}(.*?)${MARK}`).exec(output)?.[1]?.split(':') ?? [];
};

const inTerminal = async (tool: SetupTool) =>
  [userBinDirectory(homeDirectory()), ...(await shellPath())].some((directory) =>
    existsSync(join(directory, tool)),
  );

export const checkTools = ({ ownCli = namedCli(), ...setup }: ToolSetup = {}) =>
  Promise.all(objectKeys(TOOLS).map((tool) => check(tool, { ...setup, ownCli })));

// Where to add ~/.local/bin when the shell doesn't have it.
const profileFor = (shell = process.env.SHELL ?? '') => {
  if (shell.endsWith('/zsh')) return '~/.zshrc';

  if (shell.endsWith('/bash')) return '~/.bash_profile';

  return "your shell's profile";
};

/**
 * Links a bundled CLI into ~/.local/bin, so it works in the owner's terminal too. A command
 * already there is theirs and stays. When Terminal's PATH lacks ~/.local/bin, says what to add.
 */
export const linkTool = async (tool: SetupTool, bundle: { tools?: string; manifest?: string }) => {
  const source = bundle.tools && join(bundle.tools, tool);

  if (!source || !carried(bundle.manifest, tool) || !existsSync(source)) {
    throw new Error(`This app doesn't offer ${tool} for Terminal.`);
  }

  const directory = userBinDirectory(homeDirectory());
  const target = join(directory, tool);

  if (
    existsSync(target) ||
    (await lstat(target).catch(
      () =>
        /* An absent symlink is fine; creating the link still reports write failures. */ undefined,
    ))
  ) {
    throw new Error(`~/.local/bin/${tool} already exists.`);
  }

  await mkdir(directory, { recursive: true });
  await symlink(source, target);

  if ((await shellPath()).includes(directory)) return { path: target };

  return {
    path: target,
    addToPath: { line: 'export PATH="$HOME/.local/bin:$PATH"', profile: profileFor() },
  };
};
