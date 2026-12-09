import { existsSync, mkdirSync, statSync } from 'node:fs';
import { delimiter, dirname } from 'node:path';

import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { getLogger } from '@logtape/logtape';
import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { canonicalPath } from '~/server/files/access';
import { safeEnvironment } from '~/server/processes/environment';
import { absoluteDirectories } from '~/server/processes/search-path';

import { compileSandboxRules, everCompiled } from './rules';
import type { SandboxRule } from './rules';

export type Sandbox =
  | {
      kind: 'bwrap';
      binary: string;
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
  if (platform === 'darwin') {
    return existsSync(SANDBOX_EXEC) ? { kind: 'seatbelt', binary: SANDBOX_EXEC } : undefined;
  }

  if (platform !== 'linux') return undefined;

  // oxlint-disable-next-line visor/comments
  // Bun.which alone wouldn't read the PATH as it is now.
  const binary = Bun.which('bwrap', { PATH: absoluteDirectories().join(delimiter) });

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

export const withBlocked = (sandbox: Sandbox, blocked: readonly string[]): Sandbox =>
  sandbox.kind === 'seatbelt' ? { ...sandbox, blocked } : sandbox;

const directoriesAbove = (path: string): string[] => {
  const parent = dirname(path);

  return parent === path ? [] : [parent, ...directoriesAbove(parent)];
};

// oxlint-disable-next-line visor/comments
// Renaming any directory above a protected path would unprotect it, so those are held in place, as is each
// directory opened inside a hidden one, which a link in its place would turn into a way out.
const heldDirectories = (rules: readonly SandboxRule[]) => [
  ...new Set(
    rules.flatMap(({ path, access }) => (access === 'open' ? [path] : directoriesAbove(path))),
  ),
];

// A directory mounted onto itself can't be renamed, removed or replaced. Outermost first, so a mount
// never covers one made before it.
const bwrapHeld = (rules: readonly SandboxRule[]) =>
  heldDirectories(rules.filter((rule) => existsSync(rule.path)))
    // Only real folders: a link's target is held under its own name.
    .filter(
      (directory) => dirname(directory) !== directory && canonicalPath(directory) === directory,
    )
    .toSorted((first, second) => first.length - second.length)
    .flatMap((directory) => ['--bind', directory, directory]);

// oxlint-disable-next-line visor/comments
// Bubblewrap can only hide what exists, and a background job outlives the moment it started. Where
// a directory can't be made, its owner can't make it either.
const makeHiddenDirectories = (rules: readonly SandboxRule[]) => {
  for (const rule of rules) {
    if (rule.directory && !existsSync(rule.path)) {
      try {
        mkdirSync(rule.path, { recursive: true, mode: 0o700 });
      } catch {
        logger.warning("A directory the sandbox hides couldn't be made ahead of its owner.");
      }
    }
  }
};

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

const sbplString = (value: string) =>
  `"${value.replaceAll('\\', String.raw`\\`).replaceAll('"', String.raw`\"`)}"`;

// Seatbelt prefers narrower operations; naming all three lets later path rules win.
const OPERATIONS = ['file*', 'file-read*', 'file-write*'] as const;

const each = (verdict: 'allow' | 'deny', path: string) =>
  OPERATIONS.map((operation) => `(${verdict} ${operation} (subpath ${path}))`);

// oxlint-disable-next-line visor/comments
// File rules don't cover connecting to a Unix socket, like the SSH agent's or Rex's.
const sockets = (verdict: 'allow' | 'deny', path: string) =>
  `(${verdict} network-outbound (remote unix-socket (subpath ${path})))`;

const SEATBELT: Record<SandboxRule['access'], (path: string) => string[]> = {
  hidden: (path) => [...each('deny', path), sockets('deny', path)],
  open: (path) => [...each('allow', path), sockets('allow', path)],
  read: (path) => [`(allow file-read* (subpath ${path}))`, `(deny file-write* (subpath ${path}))`],
};

// The Keychain holds logins the file rules can't hide, such as Claude Code's and Git's saved
// passwords. A program reaches them through these services, so a sandboxed command is kept from the
// services, and from the tool that prints Keychain items.
const KEYCHAIN_TOOL = '/usr/bin/security';

const KEYCHAIN_SERVICES = ['com.apple.SecurityServer', 'com.apple.securityd', 'com.apple.secd'];

// Seatbelt judges a path as it is spelled, so each held directory refuses writes to itself.
const seatbeltHeld = (rules: readonly SandboxRule[]) =>
  heldDirectories(rules).map(
    (directory) => `(deny file-write* (literal ${sbplString(directory)}))`,
  );

const seatbeltProfile = (rules: readonly SandboxRule[], blocked: readonly string[] = []) =>
  [
    '(version 1)',
    '(allow default)',
    ...rules.flatMap((rule) => SEATBELT[rule.access](sbplString(rule.path))),
    ...seatbeltHeld(rules),
    // Whoever reaches a DevTools port drives that browser, and Visor's own port is where its tools are.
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

// oxlint-disable-next-line visor/comments
/**
 * Runs the command in the sandbox. `readOnly` names directories this command may read and not change,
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
    makeHiddenDirectories(compiled);

    const args = bwrapArguments(compiled, sandbox.alone).map(singleQuote).join(' ');

    execution.command = `exec ${singleQuote(sandbox.binary)} ${args} -- /bin/bash -c "$VISOR_COMMAND"`;

    return;
  }

  execution.env.VISOR_SANDBOX = seatbeltProfile(compiled, sandbox.blocked);
  execution.command = `exec ${singleQuote(sandbox.binary)} -p "$VISOR_SANDBOX" /bin/bash -c "$VISOR_COMMAND"`;
};
