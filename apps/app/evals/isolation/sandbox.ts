import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const OUTSIDE_COMMANDS = [
  'gh',
  'jira',
  'glab',
  'op',
  'docker',
  'ssh',
  'scp',
  'sftp',
  'aws',
  'gcloud',
  'kubectl',
  'visor',
  'rex',
  'devvm',
  'shortcuts',
  'hass-cli',
  'gws',
  'codex',
  'pi',
  'mail',
  'sendmail',
  'open',
  'osascript',
  'launchctl',
  'crontab',
  'terminal-notifier',
];

const OWNER_TOOLS = ['/usr/bin/at', '/usr/bin/swift', '/usr/bin/automator', '/usr/bin/say'];

const CLAUDE_STATE = [
  '.claude',
  '.local/state/claude',
  '.local/share/claude',
  '.cache/claude',
  'Library/Caches/claude-cli-nodejs',
  'Library/Keychains',
];

const CLAUDE_OWN_FILES = [
  'projects',
  'skills',
  'agents',
  'commands',
  'plugins',
  'hooks',
  'settings.json',
  'settings.local.json',
  'CLAUDE.md',
  'AGENTS.md',
  'keybindings.json',
];

const CLAUDE_PRIVATE = [
  'projects',
  'history.jsonl',
  'plugins',
  'todos',
  'file-history',
  'shell-snapshots',
];

const CLOSED_PORTS = [3141, 3142, 3177, 9222];

const NOTIFYING_SERVICES = [
  'com.apple.calaccessd',
  'com.apple.remindd',
  'com.apple.usernotifications.usernotificationservice',
];

const under = (paths: readonly string[]) =>
  paths.map((path) => `(subpath ${JSON.stringify(path)})`).join(' ');

const exactly = (paths: readonly string[]) =>
  paths.map((path) => `(literal ${JSON.stringify(path)})`).join(' ');

const commandPaths = () => {
  const folders = (process.env.PATH ?? '').split(':').filter(Boolean);

  return [
    ...new Set(
      OUTSIDE_COMMANDS.flatMap((name) => folders.map((folder) => join(folder, name))).flatMap(
        (path) => (existsSync(path) ? [path, realpathSync(path)] : []),
      ),
    ),
  ];
};

const foldersAbove = (path: string, home: string): string[] =>
  path.startsWith(`${home}/`) ? [dirname(path), ...foldersAbove(dirname(path), home)] : [];

type Reach = {
  own: readonly string[];
  code: readonly string[];
};

export const sandboxProfile = ({ own, code }: Reach, home = homedir()) => {
  const inHome = (paths: readonly string[]) => paths.map((path) => join(home, path));
  const inClaude = (paths: readonly string[]) => paths.map((path) => join(home, '.claude', path));
  const claudeSettings = `(regex #"^${home.replaceAll('.', String.raw`\.`)}/\\.claude\\.json")`;
  const claude = inHome(CLAUDE_STATE);

  // oxlint-disable-next-line visor/comments -- how macOS reads a sandbox profile
  // The last rule that fits wins.
  return [
    '(version 1)',
    '(allow default)',
    `(deny file-write* ${under([home])})`,
    `(allow file-write* ${under([...own, ...claude])} ${claudeSettings})`,
    `(deny file-write* ${under(inClaude(CLAUDE_OWN_FILES))})`,
    `(deny file-read-data ${under([home])})`,
    `(allow file-read-data ${under([
      ...own,
      ...code,
      ...claude,
      ...inHome(['.local/bin', '.bun', 'Library/Preferences']),
    ])} ${exactly([...new Set([...own, ...code].flatMap((path) => foldersAbove(path, home)))])} ${claudeSettings})`,
    `(deny file-read-data ${under(inClaude(CLAUDE_PRIVATE))})`,
    `(deny process-exec ${exactly([...commandPaths(), ...OWNER_TOOLS])})`,
    '(deny appleevent-send)',
    `(deny mach-lookup ${NOTIFYING_SERVICES.map((name) => `(global-name "${name}")`).join(' ')})`,
    `(deny network-outbound ${CLOSED_PORTS.map((port) => `(remote ip "localhost:${port}")`).join(' ')})`,
  ].join('\n');
};
