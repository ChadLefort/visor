import { existsSync, statSync } from 'node:fs';
import { delimiter, dirname } from 'node:path';

import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { getLogger } from '@logtape/logtape';
import { singleQuote } from '@visor/shared/shell-quote';

import { canonicalPath } from '@/server/files/access';
import { safeEnvironment } from '@/server/processes/environment';
import { absoluteFolders } from '@/server/setup/search-path';

import { compileSandboxRules, everCompiled, type SandboxRule } from './rules';

export type Sandbox =
  | {
      kind: 'bwrap';
      binary: string;
      /** What keeps a command to its own processes, where this machine needs and can do that. */
      alone?: readonly string[];
    }
  | {
      kind: 'seatbelt';
      binary: string;
      /** Addresses no sandboxed command may reach, as `localhost:9433` or `*:9222`. */
      blocked?: readonly string[];
    };

const logger = getLogger(['visor', 'sandbox']);

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

const SETUID = 0o4000;

/**
 * Bubblewrap usually runs a command in a user namespace, which is refused the files of processes
 * outside it. It makes none for root, or when it's installed setuid, and then a command reads any
 * process's files through /proc/<pid>/root, the backend's included, where nothing is hidden. So
 * there a command gets a process list of its own, at the cost of its background jobs ending with
 * it. Root also gives up its capabilities, which would let it unmount what hides things.
 */
const ownProcesses = (binary: string) => {
  const root = process.getuid?.() === 0;

  if (!root && !(statSync(binary).mode & SETUID)) return [];

  return ['--unshare-pid', '--proc', '/proc', ...(root ? ['--cap-drop', 'ALL'] : [])];
};

export const findSandbox = (platform: NodeJS.Platform = process.platform): Sandbox | undefined => {
  if (platform === 'darwin')
    return existsSync(SANDBOX_EXEC) ? { kind: 'seatbelt', binary: SANDBOX_EXEC } : undefined;

  if (platform !== 'linux') return undefined;

  // The PATH as it is now, which Bun.which alone wouldn't read, and none of the folders the owner
  // can write to, so nothing planted there stands in for the sandbox.
  const binary = Bun.which('bwrap', { PATH: absoluteFolders().join(delimiter) });

  if (!binary) return undefined;

  const works = (extra: readonly string[]) =>
    Bun.spawnSync([binary, '--dev-bind', '/', '/', ...extra, '--', 'true'], {
      env: safeEnvironment(),
      stdout: 'ignore',
      stderr: 'ignore',
    }).exitCode === 0;

  const alone = ownProcesses(binary);

  if (!alone.length) return works([]) ? { kind: 'bwrap', binary } : undefined;

  if (works(alone)) return { kind: 'bwrap', binary, alone };

  // Without them nothing would be hidden from the command, so there is no sandbox to speak of.
  logger.warning(
    'Bubblewrap here needs a process list of its own for each command and could not make one, so sandboxed chats can run no commands.',
  );

  return undefined;
};

/** The sandbox with the addresses its commands are kept from, where it can keep them out. */
export const withBlocked = (sandbox: Sandbox, blocked: readonly string[]): Sandbox =>
  sandbox.kind === 'seatbelt' ? { ...sandbox, blocked } : sandbox;

const foldersAbove = (path: string): string[] => {
  const parent = dirname(path);

  return parent === path ? [] : [parent, ...foldersAbove(parent)];
};

// A protected path under another name is no longer protected, and renaming or replacing any folder
// above one would give it that other name. So those folders are held in place, while what's inside
// them stays writable. So is each folder opened inside a hidden one, which a link in its place would
// turn into a way to the rest.
const heldFolders = (rules: readonly SandboxRule[]) => [
  ...new Set(
    rules.flatMap(({ path, access }) => (access === 'open' ? [path] : foldersAbove(path))),
  ),
];

// A folder mounted onto itself can't be renamed, removed or replaced. Outermost first, so a mount
// never covers one made before it.
const bwrapHeld = (rules: readonly SandboxRule[]) =>
  heldFolders(rules.filter((rule) => existsSync(rule.path)))
    // Only real folders: a link's target is held under its own name.
    .filter((folder) => dirname(folder) !== folder && canonicalPath(folder) === folder)
    .toSorted((first, second) => first.length - second.length)
    .flatMap((folder) => ['--bind', folder, folder]);

const bwrapArguments = (rules: readonly SandboxRule[], alone: readonly string[] = []) => [
  '--dev-bind',
  '/',
  '/',
  '--die-with-parent',
  ...alone,
  ...bwrapHeld(rules),
  ...rules.flatMap((rule) => {
    // Missing paths and links to nothing hold no secrets; mounting their parents would discard
    // successful writes.
    if (!existsSync(rule.path)) return [];

    if (rule.access === 'open') return ['--bind', rule.path, rule.path];

    if (rule.access === 'read') return ['--ro-bind', rule.path, rule.path];

    return statSync(rule.path).isDirectory()
      ? ['--tmpfs', rule.path]
      : ['--ro-bind', '/dev/null', rule.path];
  }),
];

const sbplString = (value: string) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

// Seatbelt prefers narrower operations; naming all three lets later path rules win.
const OPERATIONS = ['file*', 'file-read*', 'file-write*'] as const;

const each = (verdict: 'allow' | 'deny', path: string) =>
  OPERATIONS.map((operation) => `(${verdict} ${operation} (subpath ${path}))`);

const SEATBELT: Record<SandboxRule['access'], (path: string) => string[]> = {
  hidden: (path) => each('deny', path),
  open: (path) => each('allow', path),
  read: (path) => [`(allow file-read* (subpath ${path}))`, `(deny file-write* (subpath ${path}))`],
};

// The Keychain holds logins the file rules can't hide, such as Claude Code's and Git's saved
// passwords. A program reaches them through these services, so a sandboxed command is kept from the
// services, and from the tool that prints Keychain items.
const KEYCHAIN_TOOL = '/usr/bin/security';

const KEYCHAIN_SERVICES = ['com.apple.SecurityServer', 'com.apple.securityd', 'com.apple.secd'];

// Seatbelt judges a path as it is spelled, so each held folder refuses writes to itself.
const seatbeltHeld = (rules: readonly SandboxRule[]) =>
  heldFolders(rules).map((folder) => `(deny file-write* (literal ${sbplString(folder)}))`);

const seatbeltProfile = (rules: readonly SandboxRule[], blocked: readonly string[] = []) =>
  [
    '(version 1)',
    '(allow default)',
    ...rules.flatMap((rule) => SEATBELT[rule.access](sbplString(rule.path))),
    ...seatbeltHeld(rules),
    // A DevTools port has no sign-in of its own, and whoever reaches one drives that browser: its
    // pages, its cookies, and any file it can open.
    ...blocked.map((address) => `(deny network-outbound (remote tcp ${sbplString(address)}))`),
    `(deny process-exec (literal ${sbplString(KEYCHAIN_TOOL)}))`,
    `(deny mach-lookup ${KEYCHAIN_SERVICES.map((name) => `(global-name ${sbplString(name)})`).join(' ')})`,
  ].join('\n');

// What a sandboxed command starts with. Nothing that reaches a login: not the SSH agent's socket,
// nor the session bus a Linux keyring answers on.
const PASSED = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TERM',
  'COLORTERM',
  'LANG',
  'LANGUAGE',
  'TZ',
  'TMPDIR',
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'GIT_TERMINAL_PROMPT',
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_SYSTEM',
  'GIT_CONFIG_NOSYSTEM',
]);

const PASSED_FAMILIES = /^(?:LC|XDG)_/;

const SECRET = /TOKEN|SECRET|PASS(?:WORD|WD|PHRASE)|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL/i;

const sandboxEnvironment = (env: Record<string, string | undefined> = process.env) =>
  Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        (PASSED.has(entry[0]) || PASSED_FAMILIES.test(entry[0])) &&
        !SECRET.test(entry[0]),
    ),
  );

/**
 * Runs the command in the sandbox. `readOnly` names folders this command may read and not change,
 * like the project a memory review checks; the rules come after, so what they hide stays hidden.
 */
export const sandboxExecution = (
  execution: BashExecution,
  sandbox: Sandbox,
  rules: readonly SandboxRule[],
  readOnly: readonly string[] = [],
) => {
  execution.inheritEnv = false;
  execution.env = { ...sandboxEnvironment(), ...execution.env };
  execution.env.VISOR_COMMAND = execution.command;

  const compiled = [
    ...compileSandboxRules(readOnly.map((path) => ({ path, access: 'read' as const }))),
    ...everCompiled(rules),
  ];

  if (sandbox.kind === 'bwrap') {
    const args = bwrapArguments(compiled, sandbox.alone).map(singleQuote).join(' ');

    execution.command = `exec ${singleQuote(sandbox.binary)} ${args} -- /bin/bash -c "$VISOR_COMMAND"`;

    return;
  }

  execution.env.VISOR_SANDBOX = seatbeltProfile(compiled, sandbox.blocked);
  execution.command = `exec ${singleQuote(sandbox.binary)} -p "$VISOR_SANDBOX" /bin/bash -c "$VISOR_COMMAND"`;
};
