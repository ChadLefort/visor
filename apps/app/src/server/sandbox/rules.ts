import { basename, dirname, join, resolve } from 'node:path';

import { contains } from '@visor/shared/profile/paths.node';

import { profileDirectories } from '~/server/database/profile-paths';
import { canonicalPath } from '~/server/files/access';

export type SandboxRule = { path: string; access: 'hidden' | 'open' | 'read'; owned?: true };

type RuleInputs = {
  profile: string;
  home: string;
  platform: NodeJS.Platform;
  // oxlint-disable-next-line visor/comments
  /** Pi's own directory, which `PI_CODING_AGENT_DIR` can move away from ~/.pi/agent. */
  agentDir?: string;
  // oxlint-disable-next-line visor/comments
  /** Codex's own directory, which `CODEX_HOME` can move away from ~/.codex. */
  codexHome?: string;
  // oxlint-disable-next-line visor/comments
  /** Claude Code's own directory, which `CLAUDE_CONFIG_DIR` can move away from ~/.claude. */
  claudeConfigDir?: string;
  // oxlint-disable-next-line visor/comments
  /** The Bitwarden CLI's data directory, when `BITWARDENCLI_APPDATA_DIR` names one. */
  bitwardenData?: string;
  /** `XDG_CONFIG_HOME`, where the Bitwarden CLI keeps its data on Linux when it's set. */
  configHome?: string;
  /** `ZDOTDIR`, where zsh reads its startup files from when it's set. */
  shellFolder?: string;
  searchDirectories?: readonly string[];
  /** The SSH agent's socket, where `SSH_AUTH_SOCK` puts it. */
  agentSocket?: string;
  /** `XDG_RUNTIME_DIR`, where Linux keeps the session bus and the keyring's sockets. */
  runtimeFolder?: string;
};

// oxlint-disable-next-line visor/comments
// Antigravity's runtime, and its Google login and conversations when it keeps them in files. Its
// terms keep other software from changing them, so no conversation writes them, sandboxed or not.
const ANTIGRAVITY_RUNTIME = ['.local/opt/agy-acp', '.local/bin/agy_acp_server.par'];
const ANTIGRAVITY_STATE = '.gemini/antigravity-acp';

const HOME_SECRETS = [
  '.hermes',
  '.config/gws',
  '.local/share/visor',
  '.pi/agent/auth.json',
  // MCP servers' headers and env can carry tokens.
  '.pi/agent/mcp.json',
  '.codex/auth.json',
  '.claude/.credentials.json',
  '.codex/config.toml',
  '.claude.json',
  '.gemini/config/mcp_config.json',
];

// What signs in as the owner somewhere else: GitHub, SSH, signing keys, Git's saved passwords, clouds
// and package registries. A sandboxed conversation reads other people's words, and one talked into
// it could push or publish as the owner with any of these, so it has none of them. A job that needs
// one shouldn't run in the sandbox.
const HOME_LOGINS = [
  '.config/gh',
  '.config/glab-cli',
  '.config/hub',
  '.ssh',
  '.gnupg',
  '.netrc',
  '.git-credentials',
  '.config/git/credentials',
  '.cache/git/credential',
  '.git-credential-cache',
  '.npmrc',
  '.yarnrc.yml',
  '.pypirc',
  '.cargo/credentials.toml',
  '.gem/credentials',
  '.docker/config.json',
  '.aws',
  '.azure',
  '.config/gcloud',
  '.kube',
  '.terraform.d/credentials.tfrc.json',
  '.config/op',
];

const MAC_LOGINS = ['Library/Keychains', 'Library/Group Containers/2BUA8C4S2C.com.1password'];

const RUNTIME_LOGINS = ['bus', 'keyring', 'gnupg'];

// What runs outside the sandbox without being asked: the shell's startup files, which the backend
// reads its environment through at every start, the configuration Git and Bun run commands from,
// the Antigravity server the app starts, and the jobs the system starts at login. A conversation
// that could write one would have its code run unsandboxed, so they open only to read.
const ZSH_STARTUP = ['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.zlogout'];

const HOME_STARTUP = [
  ...ZSH_STARTUP,
  '.bash_profile',
  '.bash_login',
  '.bashrc',
  '.profile',
  '.config/fish',
  '.gitconfig',
  '.config/git',
  '.bunfig.toml',
  'Library/LaunchAgents',
  '.config/systemd/user',
  '.config/autostart',
];

// oxlint-disable-next-line visor/comments
// Where Homebrew keeps the programs its bin directories only link to. Linuxbrew's is only on Linux; on a
// Mac, /home is an automount that makes each look there wait.
const programRoots = (platform: NodeJS.Platform) => [
  '/opt/homebrew',
  '/usr/local',
  ...(platform === 'linux' ? ['/home/linuxbrew/.linuxbrew'] : []),
];

const BITWARDEN = 'Bitwarden CLI';

// Where the Bitwarden CLI keeps its data: where its own variable says, or the platform's place.
const bitwardenFolders = ({ home, platform, bitwardenData, configHome }: RuleInputs) => [
  platform === 'darwin'
    ? join(home, 'Library', 'Application Support', BITWARDEN)
    : join(home, '.config', BITWARDEN),
  ...(platform !== 'darwin' && configHome ? [join(configHome, BITWARDEN)] : []),
  ...(bitwardenData ? [bitwardenData] : []),
];

// oxlint-disable-next-line visor/comments
/**
 * In order, later rules winning: the app's profile is hidden, which covers its database, the
 * vault's CLI data, device credentials and control socket. Chats open again. Memory and scripts
 * open only to read: every chat without a project takes its memory as its own notes, and scripts
 * run outside the sandbox with their secrets, so a conversation that could write either could
 * steer or read anything through it. Scripts' secrets stay hidden. Pi's directory is read-only too,
 * since the app loads the packages its settings name, and its sign-ins stay hidden.
 */
export const sandboxRules = (inputs: RuleInputs): SandboxRule[] => {
  const {
    profile,
    home,
    agentDir,
    codexHome,
    claudeConfigDir,
    shellFolder: shellDirectory,
  } = inputs;

  const hidden = (path: string) => ({ path, access: 'hidden' as const });
  const read = (path: string) => ({ path, access: 'read' as const });

  return [
    // oxlint-disable-next-line visor/comments
    // The read-only rules come first, so that wherever one of these directories is put, even around
    // the profile, what's hidden stays so.
    ...programRoots(inputs.platform).map(read),
    ...(inputs.searchDirectories ?? []).map(read),
    ...HOME_STARTUP.map((path) => read(join(home, path))),
    ...ANTIGRAVITY_RUNTIME.map((path) => ({ ...read(join(home, path)), owned: true as const })),
    ...(shellDirectory ? ZSH_STARTUP.map((path) => read(join(shellDirectory, path))) : []),
    read(join(home, '.pi', 'agent')),
    ...(agentDir ? [read(agentDir)] : []),
    hidden(profile),
    { path: profileDirectories(profile).chats, access: 'open' },
    { path: profileDirectories(profile).memory, access: 'read' },
    { path: profileDirectories(profile).scripts, access: 'read' },
    hidden(join(profileDirectories(profile).scripts, '.env')),
    ...HOME_SECRETS.map((path) => hidden(join(home, path))),
    { ...hidden(join(home, ANTIGRAVITY_STATE)), owned: true },
    ...HOME_LOGINS.map((path) => hidden(join(home, path))),
    ...(inputs.platform === 'darwin' ? MAC_LOGINS.map((path) => hidden(join(home, path))) : []),
    ...(inputs.runtimeFolder
      ? RUNTIME_LOGINS.map((path) => hidden(join(inputs.runtimeFolder ?? '', path)))
      : []),
    ...(inputs.agentSocket ? [hidden(inputs.agentSocket)] : []),
    ...(agentDir
      ? [
          hidden(join(agentDir, 'auth.json')),
          hidden(join(agentDir, 'mcp.json')),
          hidden(join(agentDir, 'antigravity-acp-provider')),
        ]
      : []),
    ...(codexHome ? ['auth.json', 'config.toml'].map((file) => hidden(join(codexHome, file))) : []),
    ...(claudeConfigDir
      ? ['.credentials.json', '.claude.json'].map((file) => hidden(join(claudeConfigDir, file)))
      : []),
    ...bitwardenFolders(inputs).map(hidden),
  ];
};

// macOS file systems ignore case, so a differently cased path still lands on a hidden one.
const fold = (path: string) => (process.platform === 'darwin' ? path.toLowerCase() : path);

const foldedContains = (directory: string, target: string) =>
  contains(fold(directory), fold(target));

// oxlint-disable-next-line visor/comments
// Where a path really is. One that opens something is never followed through a link of its own: a
// conversation can write inside what's open to it, and a link put in an open directory's place would
// otherwise open whatever it points at, the hidden profile around it included.
const realPlace = ({ path, access }: SandboxRule) => {
  const spelled = resolve(path);

  return access === 'open'
    ? join(canonicalPath(dirname(spelled)), basename(spelled))
    : canonicalPath(spelled);
};

// oxlint-disable-next-line visor/comments
// macOS keeps temporary directories behind /private, including protected paths not created yet.
export const compileSandboxRules = (rules: readonly SandboxRule[]) =>
  rules.flatMap((rule) =>
    [...new Set([resolve(rule.path), realPlace(rule)])].map((path) => ({ ...rule, path })),
  );

const places = new WeakMap<readonly SandboxRule[], Set<string>[]>();

/**
 * The rules with every real place each path has had since these rules were first used. A link one
 * command makes, something writes a secret through, and a later command removes would otherwise
 * leave what it led to covered by nothing.
 */
export const everCompiled = (rules: readonly SandboxRule[]) => {
  const seen = places.get(rules) ?? rules.map(() => new Set<string>());

  places.set(rules, seen);

  return rules.flatMap((rule, index) => {
    const kept = seen[index] ?? new Set<string>();

    for (const { path } of compileSandboxRules([rule])) kept.add(path);

    return [...kept].map((path) => ({ ...rule, path }));
  });
};

export const ownedPath = (rules: readonly SandboxRule[], path: string) =>
  rules.some(
    (rule) => rule.owned && (contains(rule.path, path) || contains(canonicalPath(rule.path), path)),
  );

export const accessTo = (rules: readonly SandboxRule[], target: string) => {
  let access: SandboxRule['access'] = 'open';

  for (const rule of everCompiled(rules)) {
    if (foldedContains(rule.path, target)) access = rule.access;
  }

  return access;
};

export const hiddenBy = (rules: readonly SandboxRule[], target: string) =>
  accessTo(rules, target) === 'hidden';
