import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Tests run against a home, config and tools of their own. A test process starts from an
 * environment of its own too: `forgetOwnerEnvironment` keeps only what a run needs (`KEPT`), so
 * nothing else the owner's shell exported reaches a test or anything it starts. This guard holds
 * every test process to that, and the processes they start: every child carries the test's Git
 * config, and its refusing stand-ins ahead of any real CLI on its PATH, even where code built its
 * env from scratch. It refuses, and reports, a spawn of a real workplace, provider or desktop CLI, a
 * child given the owner's real home or Git config, a Bun child with no home, a connection to
 * anything but loopback, to the owner's own Visor ports or to a Unix socket the test didn't make,
 * the keychain through `Bun.secrets`, and files in the real home, through `Bun.file` and
 * `Bun.write` here and through `node:fs` where `guardFiles` is mocked in. The bun preload, the
 * Playwright config (the runner and its workers) and the demo the end-to-end tests start all install
 * it. `Bun.$` starts its children natively, out of the guard's sight, so it's held only by the test
 * environment and refusing stand-ins it inherits; product code doesn't use it.
 */

/** Tools a test may only reach through a stand-in of its own, by what each would touch. */
const REAL_TOOLS: Record<string, string> = {
  gh: 'GitHub',
  jira: 'Jira',
  glab: 'GitLab',
  op: '1Password',
  docker: 'Docker',
  visor: 'the installed Visor',
  security: 'the keychain',
  ssh: 'SSH keys and hosts',
  rex: "the owner's Rex terminals",
  herdr: "the owner's Herdr panes",
  tmux: "the owner's tmux sessions",
  'dns-sd': 'Bonjour on the real network',
  'avahi-publish': 'mDNS on the real network',
  'avahi-browse': 'mDNS on the real network',
  'avahi-resolve': 'mDNS on the real network',
  osascript: 'apps on the desktop',
  open: 'apps on the desktop',
  'xdg-open': 'apps on the desktop',
  'terminal-notifier': 'desktop notifications',
  launchctl: "the login session's services",
  defaults: "the owner's macOS preferences",
  claude: 'a model provider',
  codex: 'a model provider',
  pi: 'a model provider',
  dscacheutil: 'the OS account, which answers the real home',
  getent: 'the OS account, which answers the real home',
};

// Found on a child's PATH, these reach a real service; the system's own tools, security, ssh,
// open and the rest, are on every PATH, so those count only when started outright.
const ON_PATH = [
  'gh',
  'jira',
  'glab',
  'op',
  'docker',
  'visor',
  'rex',
  'herdr',
  'tmux',
  'claude',
  'codex',
  'pi',
];

// The backend daemon looks up the OS account and enters its login shell, real home and all, unless
// it's told it already has its environment, and the backend CLI's `start` launches it that way. Both
// happen inside the child, out of this guard's sight, so they're refused as they start.
const DAEMONS = ['/server/shared-backend.js', '/local-backend/daemon.ts'];
const BACKEND_CLIS = ['/server/backend-cli.js', '/local-backend/cli.ts'];
const OWNER_ENVIRONMENT_READY = '--owner-environment-ready';

const startsRealBackend = (command: readonly string[]) => {
  const script = (suffixes: string[]) =>
    command.some((arg) => suffixes.some((suffix) => arg.endsWith(suffix)));

  if (script(DAEMONS))
    return !command.includes(OWNER_ENVIRONMENT_READY) && !command.includes('--help');

  return script(BACKEND_CLIS) && command.includes('start');
};

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

// The guard's own looks at files, taken as this module loads, before `guardFiles` wraps node:fs
// for the tests, so the guard never refuses itself.
const own = { realpath: realpathSync, stat: statSync, exists: existsSync };

const canonical = (path: string) => {
  try {
    return own.realpath(path);
  } catch {
    return resolve(path);
  }
};

const TEMP = [tmpdir(), canonical(tmpdir())];

// A stand-in is a script a test wrote under the temp folder, or a fixture in the checkout.
const isStandIn = (path: string) => {
  const real = canonical(path);

  return (
    TEMP.some((folder) => real.startsWith(`${folder}/`)) ||
    (real.startsWith(ROOT) && !real.includes('/node_modules/'))
  );
};

const accountHome = () => {
  const uid = process.getuid?.();

  const command =
    process.platform === 'darwin'
      ? ['/usr/bin/dscacheutil', '-q', 'user', '-a', 'uid', String(uid)]
      : ['getent', 'passwd', String(uid)];

  try {
    const output = Bun.spawnSync(command, { env: { LC_ALL: 'C' } }).stdout.toString();

    const home =
      process.platform === 'darwin'
        ? /^dir: (.+)$/m.exec(output)?.[1]
        : output.trim().split(':')[5];

    if (home) return canonical(home);
  } catch {
    // Read from the account below instead.
  }

  return canonical(userInfo().homedir);
};

declare global {
  var visorRealHome: string | undefined;
}

/**
 * The owner's real home, from the OS account rather than HOME, which a test process replaces. Kept
 * once a process, before the guard refuses the account lookup itself.
 */
export const realHome = () => (globalThis.visorRealHome ??= accountHome());

const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

type Env = Record<string, string | undefined>;

const executableOf = (command: readonly string[], env: Env, cwd?: string) => {
  const [first = '', ...rest] = command;
  // `env gh …` starts gh.
  const name = basename(first) === 'env' ? (rest.find((arg) => !arg.includes('=')) ?? '') : first;

  if (isAbsolute(name)) return name;

  if (name.includes('/')) return resolve(cwd ?? process.cwd(), name);

  return Bun.which(name, { PATH: env.PATH ?? '', cwd }) ?? name;
};

const spawnProblems = (command: readonly string[], env: Env, realHome: string, cwd?: string) => {
  const problems: string[] = [];
  const executable = executableOf(command, env, cwd);
  const tool = REAL_TOOLS[basename(executable)];

  if (tool && !isStandIn(executable))
    problems.push(`started the real ${executable}, which reaches ${tool}; pass a stand-in's path`);

  if (startsRealBackend(command))
    problems.push(
      `started the backend without ${OWNER_ENVIRONMENT_READY}, so it enters the owner's real home and login shell`,
    );

  // Bun and Node read the account's home without one; other tools then just have none.
  if (!env.HOME && (executable === process.execPath || /^(?:bun|node)$/.test(basename(executable))))
    problems.push('gave a Bun or Node child no HOME, so it reads the real one');
  else if (env.HOME && canonical(env.HOME) === realHome)
    problems.push(`gave a child the real HOME ${realHome}`);

  if (!env.GIT_CONFIG_GLOBAL || canonical(env.GIT_CONFIG_GLOBAL).startsWith(`${realHome}/`))
    problems.push('gave a child no test GIT_CONFIG_GLOBAL, so its git reads ~/.gitconfig');

  if (env.GIT_CONFIG_NOSYSTEM !== '1')
    problems.push('gave a child no GIT_CONFIG_NOSYSTEM, so its git reads the system config');

  for (const name of ON_PATH) {
    const found = Bun.which(name, { PATH: env.PATH ?? '' });

    if (found && !isStandIn(found))
      problems.push(`gave a child a PATH where ${name} is the real ${found}`);
  }

  return problems.length
    ? [`Test isolation: \`${command.join(' ')}\` ${problems.join('; ')}.`]
    : [];
};

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|::1|\[::1\]|0\.0\.0\.0|.+\.localhost)$/i;

// The owner's own Visor answers on these on loopback: BACKEND_PORT and DEMO_PORT in
// apps/app/src/lib/ports.server.ts, which the guard sits below.
const OWNER_PORTS: Record<number, string> = { 3141: 'backend', 3142: 'demo' };

/** Where a connection goes: a Unix socket's path, or a host and port. */
type Target = { unix: string } | { host: string; port: number };

const DEFAULT_PORTS: Record<string, number> = {
  'http:': 80,
  'ws:': 80,
  'https:': 443,
  'wss:': 443,
};

const fetchTarget = (input: unknown, init?: BunFetchRequestInit): Target | undefined => {
  if (init?.unix) return { unix: init.unix };

  const url =
    input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);

  try {
    const { protocol, hostname, port, pathname } = new URL(url);

    // `ws+unix:///path/to.sock:/route`, as Bun opens a WebSocket on a Unix socket.
    if (protocol === 'ws+unix:') return { unix: pathname.split(':')[0] ?? '' };

    const fallback = DEFAULT_PORTS[protocol];

    return fallback === undefined ? undefined : { host: hostname, port: Number(port) || fallback };
  } catch {
    return undefined;
  }
};

// `connect(port, host)`, `connect(path)` or `connect({ host, port, path })`, or those arguments as
// one array, which is how `net.connect`, `tls.connect` and `http` hand them to the socket.
const socketTarget = (args: unknown[]): Target | undefined => {
  const [first, second] = args;

  if (Array.isArray(first)) return socketTarget(first);

  if (typeof first === 'object' && first !== null) {
    const options = first as {
      host?: string;
      hostname?: string;
      port?: number | string;
      path?: string;
      unix?: string;
    };

    const unix = options.path || options.unix;

    if (unix) return { unix };

    return { host: options.host ?? options.hostname ?? 'localhost', port: Number(options.port) };
  }

  if (typeof first === 'string' && !/^\d+$/.test(first)) return { unix: first };

  return { host: typeof second === 'string' ? second : 'localhost', port: Number(first) };
};

type SpawnOptions = { env?: Env; cwd?: string };

// The test's Git config, which every child a test starts carries where its env leaves it out,
// however that env was built: without it, a child's git reads the owner's, and the system config's
// credential helper reaches the keychain. It's carried rather than refused because product code
// builds small envs of its own on purpose (process capture, the owner's environment, the durable
// CLI, device and owner stores), and that code mustn't forward Git config in production just so a
// test can see it. A value the caller set itself is never replaced, so a caller's real or empty
// GIT_CONFIG_GLOBAL is still refused.
const CARRIED = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'];

const REFUSING = '.refusing-bin';

/** What the guard carries into a child, taken from the test's own environment as it installs. */
type Carried = { values: Env; refusing?: string };

const carriedFrom = (env: Env): Carried => {
  const first = env.PATH?.split(delimiter)[0];

  return {
    values: Object.fromEntries(CARRIED.map((name) => [name, env[name]])),
    refusing: first && basename(first) === REFUSING ? first : undefined,
  };
};

const realToolIn = (folder: string) =>
  ON_PATH.some((name) => {
    const found = Bun.which(name, { PATH: folder });

    return found !== null && !isStandIn(found);
  });

// The refusing stand-ins go in just before the first folder that holds a real CLI, so a test's own
// stand-ins ahead of it still answer, and a PATH with none is left as it was. Code that builds a
// login-shell PATH, as the backend does, would otherwise find the real tools; a stand-in that
// answers instead exits 97 and says why, so a test that runs one still fails where it does.
const refusingPath = (path: string, refusing: string) => {
  const folders = path.split(delimiter);
  const at = folders.findIndex(realToolIn);

  if (at === -1 || folders.slice(0, at).includes(refusing)) return path;

  return [...folders.slice(0, at), refusing, ...folders.slice(at)].join(delimiter);
};

const withTestGit = (env: Env, { values, refusing }: Carried): Env => {
  const carried: Env = {
    ...values,
    ...Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined)),
  };

  if (refusing && carried.PATH !== undefined) carried.PATH = refusingPath(carried.PATH, refusing);

  return carried;
};

// `spawn(command, options)` or `spawn({ cmd, ...options })`, with the test's Git config and refusing
// stand-ins carried into an env the caller built.
const spawnArgs = <Args extends unknown[]>(args: Args, carry: Carried) => {
  const [first, second] = args;

  const options: SpawnOptions & { cmd?: unknown[] } = (Array.isArray(first) ? second : first) ?? {};

  // Given no env, Bun starts a child with the environment this process started with, not
  // process.env as the preload left it: the real HOME, credentials and the owner's own visor. So a
  // child always gets process.env as it is now. It needs no withTestGit: the preload or the runner
  // has already put the test Git config and the refusing PATH there.
  const env = options.env ? withTestGit(options.env, carry) : { ...process.env };
  const carried = { ...options, env };
  const command = (Array.isArray(first) ? first : (options.cmd ?? [])).map(String);

  return {
    command,
    env,
    cwd: options.cwd,
    args: (Array.isArray(first) ? [first, carried, ...args.slice(2)] : [carried]) as Args,
  };
};

type Isolation = {
  /** What tests touched since the last call, which a harness fails the test with. */
  takeViolations: () => string[];
  /** Refuses a file in the real home, for `guardFiles`, which reaches node:fs for the guard. */
  checkPath: CheckPath;
};

/** Refuses a path in the real home; a probe, which only looks, only where something is there. */
type CheckPath = (path: unknown, what: string, probe: boolean) => void;

type Refuse = (messages: string[]) => void;

/**
 * Installs the guard in this process: what it refuses throws where it happens and is also kept for
 * `takeViolations`, so a refusal that code catches still fails the test. `onViolation` hears each
 * as it happens, for a process with no test to fail.
 */
export const guardIsolation = (onViolation?: (message: string) => void): Isolation => {
  // Once a process: Playwright loads its config and the fixtures through loaders of their own.
  globalThis.visorTestIsolation ??= installGuard(onViolation);

  return globalThis.visorTestIsolation;
};

declare global {
  var visorTestIsolation: Isolation | undefined;
}

/** What tests in this process touched since the last call, or nothing without the guard. */
const takeIsolationViolations = () => globalThis.visorTestIsolation?.takeViolations() ?? [];

const guardSpawns = (refuse: Refuse, home: string) => {
  const spawn = Bun.spawn;
  const spawnSync = Bun.spawnSync;
  const carry = carriedFrom(process.env);

  const checkSpawn = <Args extends unknown[]>(given: Args) => {
    const { command, env, cwd, args } = spawnArgs(given, carry);

    refuse(spawnProblems(command, env, home, cwd));

    return args;
  };

  Object.assign(Bun, {
    spawn: (...args: Parameters<typeof spawn>) => spawn(...checkSpawn(args)),
    spawnSync: (...args: Parameters<typeof spawnSync>) => spawnSync(...checkSpawn(args)),
  });
};

// A test reaches only the Unix sockets it made, in a folder made after its process started, as
// mkdtemp makes one, or one that isn't there, which reaches nothing. The real services' sockets were
// all there before it: Rex's and the owner's own Visor's in the home, the SSH and GPG agents',
// Docker's and tmux's there or in /tmp, and Chrome's and the desktop app's in the temp folder, so
// neither folder vouches for a socket by itself.
const socketProblem = (socket: string, what: string) => {
  const real = canonical(socket);

  if (!own.exists(real)) return undefined;

  let made = 0;

  try {
    // Filesystems that keep no birth time report 0, and a change time is the next best.
    const { birthtimeMs, ctimeMs } = own.stat(dirname(real));

    made = birthtimeMs || ctimeMs;
  } catch {
    // A folder that isn't there was made by no test either.
  }

  // A second's slack for timestamps coarser than the clock.
  return made >= performance.timeOrigin - 1000
    ? undefined
    : `${what} reached the Unix socket ${real}, which no test made, so it's a real service's; serve a fixture on a socket in a folder from mkdtemp`;
};

const targetProblem = (target: Target, what: string) => {
  if ('unix' in target) return socketProblem(target.unix, what);

  if (target.host !== '' && !LOOPBACK.test(target.host))
    return `${what} reached ${target.host}; tests reach only loopback`;

  const owner = OWNER_PORTS[target.port];

  return owner
    ? `${what} reached port ${target.port}, where the owner's own Visor ${owner} listens; start a fixture on port 0 and use the port it got`
    : undefined;
};

/** Why a connection to `target` by `what` is refused, as a whole sentence, or undefined. */
type TargetRule = (target: Target, what: string) => string | undefined;

const isolationRule: TargetRule = (target, what) => {
  const problem = targetProblem(target, what);

  return problem && `Test isolation: ${problem}.`;
};

// Gives back what puts the four as they were.
const guardConnections = (refuse: Refuse, rule: TargetRule) => {
  const check = (target: Target | undefined, what: string) => {
    const problem = target && rule(target, what);

    if (problem) refuse([problem]);
  };

  const connect = Bun.connect;

  Object.assign(Bun, {
    connect: (options: Parameters<typeof connect>[0]) => {
      check(socketTarget([options]), 'Bun.connect');

      return connect(options);
    },
  });

  const fetch = globalThis.fetch;

  globalThis.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: BunFetchRequestInit) => {
      check(fetchTarget(input, init), 'fetch');

      return fetch(input, init);
    },
    fetch,
  );

  const WebSocket = globalThis.WebSocket;

  globalThis.WebSocket = class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      check(fetchTarget(url), 'WebSocket');
      super(url, protocols);
    }
  };

  // Every Node socket connects here: `net.connect`, `tls.connect`, `http` and `new Socket()` alike.
  const socketConnect = net.Socket.prototype.connect as (...args: unknown[]) => net.Socket;

  Object.assign(net.Socket.prototype, {
    connect(this: net.Socket, ...args: unknown[]) {
      check(socketTarget(args), 'a socket');

      return socketConnect.apply(this, args);
    },
  });

  return () => {
    Object.assign(Bun, { connect });
    globalThis.fetch = fetch;
    globalThis.WebSocket = WebSocket;
    Object.assign(net.Socket.prototype, { connect: socketConnect });
  };
};

/**
 * Holds this process's fetch, WebSocket, `Bun.connect` and Node sockets (`net`, `tls`, `http`) to
 * 127.0.0.1 on `ports`, for a process another device drives, like the bench's sealed demo:
 * another host, another port on this machine or a Unix socket, as a request could name, is refused.
 * Gives back what lifts it.
 */
export const sealConnections = (ports: () => Iterable<number>) =>
  guardConnections(
    (messages) => {
      if (messages.length) throw new Error(messages.join('\n'));
    },
    (target, what) => {
      if ('unix' in target)
        return `${what} reached the Unix socket ${target.unix}; this process reaches only its own servers.`;

      return target.host === '127.0.0.1' && new Set(ports()).has(target.port)
        ? undefined
        : `${what} reached ${target.host}:${target.port}; this process reaches only its own servers.`;
    },
  );

const pathOf = (value: unknown) => {
  if (typeof value === 'string') return value;

  if (value instanceof URL) return value.protocol === 'file:' ? fileURLToPath(value) : undefined;

  return value instanceof Uint8Array ? new TextDecoder().decode(value) : undefined;
};

// Another repository can preload this guard from a checkout, like the owner's private visor, so the
// project whose bunfig.toml started the run is trusted too, though never the home itself.
const testedProject = () => {
  for (let folder = process.cwd(); dirname(folder) !== folder; folder = dirname(folder))
    if (own.exists(join(folder, 'bunfig.toml')))
      return canonical(folder) === realHome() ? undefined : canonical(folder);

  return undefined;
};

/**
 * What a test may touch in the real home: the checkout it runs from and the project it tests, which
 * can live there, and Bun's and Playwright's own installs. A folder above one of them, the home itself among them, may
 * be looked at, and so may a file that isn't there, as module and config lookups walk up through
 * the home looking for one.
 */
const homeFiles = (home: string) => {
  const open = [
    canonical(ROOT),
    testedProject(),
    dirname(dirname(process.execPath)),
    process.env.PLAYWRIGHT_BROWSERS_PATH,
  ]
    .filter((folder) => folder !== undefined)
    .map((folder) => resolve(folder));

  return (value: unknown, what: string, probe: boolean) => {
    const path = pathOf(value);
    const full = path === undefined ? undefined : resolve(path);

    if (full === undefined || !within(full, home) || open.some((folder) => within(full, folder)))
      return;

    if (probe && (open.some((folder) => within(folder, full)) || !own.exists(full))) return;

    return `Test isolation: ${what} reached ${full} in the real home; make a folder with mkdtemp and pass it in.`;
  };
};

// Bun's own file and keychain calls; node:fs is `guardFiles`'s, since only a module mock reaches it.
const guardBunFiles = (checkPath: CheckPath, refuse: Refuse) => {
  const { file, write } = Bun;

  const keychain = () =>
    refuse([
      'Test isolation: Bun.secrets reached the keychain; give the code a store of its own instead.',
    ]);

  Object.assign(Bun, {
    file: (...args: Parameters<typeof file>) => {
      checkPath(args[0], 'Bun.file', false);

      return file(...args);
    },
    write: (...args: Parameters<typeof write>) => {
      checkPath(args[0], 'Bun.write', false);

      return write(...args);
    },
    secrets: { get: keychain, set: keychain, delete: keychain },
  });
};

const installGuard = (onViolation?: (message: string) => void): Isolation => {
  const home = realHome();
  const violations: string[] = [];

  const refuse = (messages: string[]) => {
    if (!messages.length) return;

    violations.push(...messages);

    for (const message of messages) onViolation?.(message);

    throw new Error(messages.join('\n'));
  };

  const files = homeFiles(home);

  const checkPath: CheckPath = (path, what, probe) => {
    const problem = files(path, what, probe);

    if (problem) refuse([problem]);
  };

  guardSpawns(refuse, home);
  guardConnections(refuse, isolationRule);
  guardBunFiles(checkPath, refuse);

  return { takeViolations: () => violations.splice(0), checkPath };
};

// node:fs by the paths each function takes. A probe only looks, so it's refused only on what's there.
const ONE_PATH = [
  'appendFile',
  'chmod',
  'chown',
  'createReadStream',
  'createWriteStream',
  'lchmod',
  'lchown',
  'lutimes',
  'mkdir',
  'mkdtemp',
  'open',
  'openAsBlob',
  'opendir',
  'readdir',
  'readFile',
  'readlink',
  'rm',
  'rmdir',
  'statfs',
  'truncate',
  'unlink',
  'utimes',
  'watch',
  'watchFile',
  'writeFile',
];

const PROBES = ['access', 'exists', 'lstat', 'realpath', 'stat'];
const TWO_PATHS = ['copyFile', 'cp', 'link', 'rename', 'symlink'];

type FileModule = Record<string, unknown>;

// A symlink's target is relative to the link's own folder, not the working one.
const pathsOf = (name: string, paths: unknown[]) => {
  const [target, link] = paths.map(pathOf);

  return name.startsWith('symlink') && target !== undefined && link !== undefined
    ? [resolve(dirname(resolve(link)), target), link]
    : paths;
};

// A promise function refuses as it fails, by rejecting.
const guardedModule = (module: FileModule, checkPath: CheckPath, promises: boolean) => {
  const guarded: FileModule = { ...module };

  const wrap = (names: string[], paths: number, probe: boolean) => {
    for (const name of names.flatMap((each) => [each, `${each}Sync`])) {
      const original = module[name];

      if (typeof original !== 'function') continue;

      // Keeps what hangs off the original, like `realpathSync.native`.
      guarded[name] = Object.assign(function (this: unknown, ...args: unknown[]) {
        try {
          for (const path of pathsOf(name, args.slice(0, paths))) checkPath(path, name, probe);
        } catch (error) {
          if (promises) return Promise.reject(error);

          throw error;
        }

        return Reflect.apply(original, this, args);
      }, original);
    }
  };

  wrap(ONE_PATH, 1, false);
  wrap(PROBES, 1, true);
  wrap(TWO_PATHS, 2, false);

  return guarded;
};

/**
 * node:fs and node:fs/promises, given as they are, refusing files in the real home, for the bun
 * preload to mock in: Bun's named imports of node:fs are copies, so only a module mock reaches every
 * caller, and Playwright, the demo and the bench, which have none, go without.
 */
export const guardFiles = (fs: FileModule, promises: FileModule) => {
  const { checkPath } = guardIsolation();
  const guardedPromises = guardedModule(promises, checkPath, true);
  const guardedFs = { ...guardedModule(fs, checkPath, false), promises: guardedPromises };

  return {
    fs: { ...guardedFs, default: guardedFs },
    promises: { ...guardedPromises, default: guardedPromises },
  };
};

/**
 * Stand-ins that refuse, in a folder in `home`, for every real tool, so a lookup by name never
 * reaches the real one. Returns the folder to put first on PATH.
 */
export const refusingTools = (home: string) => {
  const folder = join(home, REFUSING);

  mkdirSync(folder, { recursive: true });

  for (const tool of Object.keys(REAL_TOOLS))
    writeFileSync(
      join(folder, tool),
      `#!/bin/sh\necho "Tests never run the real ${tool}; pass a stand-in's path instead." >&2\nexit 97\n`,
      { mode: 0o755 },
    );

  return folder;
};

/**
 * All a test process keeps of the environment it started with, which its children inherit; each
 * entry says what needs it. Everything else the owner's shell exported is gone before a test runs:
 * credentials and API keys, his Rex server and Herdr panes, the SSH agent, Docker, cloud, Jira, Git
 * and model provider settings, telemetry, and his own visor. A variable a test needs, it sets.
 */
const KEPT = new Set([
  // The clock and language tests read dates and text in.
  'TZ',
  'LANG',
  // Where every test home, fixture and socket lives.
  'TMPDIR',
  // The account the run is, which Git, the backend's account checks and the login shell read.
  'USER',
  'LOGNAME',
  'SHELL',
  // Set by Bun's test runner as it starts.
  'NODE_ENV',
  'VITEST_POOL_ID',
  'VITEST_WORKER_ID',
  // The terminal the runners and the TUI tests print to.
  'TERM',
  'NO_COLOR',
  'FORCE_COLOR',
  // CI's own workers, waits and `forbidOnly`.
  'CI',
  // Playwright's debugging switches, its Chromium, and Chrome in the Linux container.
  'PWDEBUG',
  'DEBUG',
  'PLAYWRIGHT_BROWSERS_PATH',
  'CHROME_BIN',
  // The transpiler cache the preload gives child Bun processes.
  'BUN_RUNTIME_TRANSPILER_CACHE_PATH',
  // A run's own switches for its tests: seeds to replay, the visual project, and where browser
  // tests save sheets and evidence. The `*_SCREENSHOT*` folders are matched below.
  'TODO_START_SEEDS',
  'VISOR_E2E_VISUAL',
  'FRAME_SHEETS',
  'EXTENSION_FIXTURE_EVIDENCE',
]);

const KEPT_PATTERN = /^LC_[A-Z]+$|^[A-Z_]+_SCREENSHOT(?:S|_DIR|_PHASE|_STAGE)$/;

// The owner's own folders on PATH, under his home, hold his real tools (Rex, Herdr, his visor, his
// Node). They go, but for the checkout's own and Bun's, so `bun` by name is the one running. Bun's
// folder holds the owner's global tools too, so refusing stand-ins already first, as the demo
// inherits them from the Playwright runner, stay ahead of it.
const ownerFreePath = (path: string) => {
  const home = realHome();
  const trusted = [canonical(ROOT), testedProject()].filter((folder) => folder !== undefined);
  const bun = dirname(process.execPath);

  const folders = path.split(delimiter).filter((folder) => {
    if (!folder) return false;

    const real = canonical(folder);

    return !within(real, home) || trusted.some((root) => within(real, root));
  });

  const refusing = folders.filter((folder) => basename(folder) === REFUSING);

  return [...new Set([...refusing, bun, ...folders])].join(delimiter);
};

/**
 * Unsets in `env`, by default this process's, everything a test run doesn't need (`KEPT`), and
 * takes the owner's own folders off its PATH. The bun preload, the Playwright runner and the demo
 * call it before they set the test's own home and config.
 */
export const forgetOwnerEnvironment = (env: Env = process.env) => {
  for (const name of Object.keys(env))
    if (name !== 'PATH' && !KEPT.has(name) && !KEPT_PATTERN.test(name)) delete env[name];

  env.PATH = ownerFreePath(env.PATH ?? '');
};

/** What a test process's environment needs so its children read no real config. */
export const testEnvironment = (home: string, refusing: string) => ({
  // In place of an earlier file's stand-ins, which went with its home.
  PATH: [
    refusing,
    ownerFreePath(
      (process.env.PATH ?? '')
        .split(delimiter)
        .filter((folder) => basename(folder) !== REFUSING)
        .join(delimiter),
    ),
  ].join(delimiter),
  HOME: home,
  USERPROFILE: home,
  XDG_CONFIG_HOME: join(home, '.config'),
  XDG_DATA_HOME: join(home, '.local/share'),
  XDG_CACHE_HOME: join(home, '.cache'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
});

/**
 * For Playwright, whose runner and workers load its config but no bun preload: the runner makes
 * the run's test home and environment, which its workers, Chrome and web servers inherit, and every
 * one of them installs the guard.
 */
export const isolatePlaywright = () => {
  if (!process.env.VISOR_TEST_HOME) {
    const home = mkdtempSync(join(tmpdir(), 'visor-playwright-home-'));

    // Playwright finds its own Chromium under the home, so it's named before the home changes.
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(
      homedir(),
      process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright',
    );
    forgetOwnerEnvironment();
    Object.assign(process.env, {
      ...testEnvironment(home, refusingTools(home)),
      VISOR_TEST_HOME: home,
    });
    process.on('exit', () => rmSync(home, { recursive: true, force: true }));

    // Playwright stops a run cleanly only on SIGINT, stopping its web servers, like the demo, and
    // then exiting. A timeout's SIGTERM or a closed terminal's SIGHUP would kill the runner at once,
    // skipping both and leaving this home behind, so it takes those as SIGINT. Outside a run
    // nothing handles SIGINT, and it exits.
    for (const [signal, code] of [
      ['SIGTERM', 143],
      ['SIGHUP', 129],
    ] as const)
      process.on(signal, () => {
        if (process.listenerCount('SIGINT')) process.kill(process.pid, 'SIGINT');
        else process.exit(code);
      });
  }

  return guardIsolation();
};

/** Fails the test that touched what `guardIsolation` refuses, even where the code caught it. */
export const failIfTouched = () => {
  const touched = takeIsolationViolations();

  if (touched.length) throw new Error(touched.join('\n'));
};

/**
 * Throws unless this process has a temporary home, as the test preload gives it. The fixtures that
 * open the app call it, so a test file started from a folder that loads no preload fails before it
 * reads or writes anything in the real home.
 */
export const requireTestHome = () => {
  const home = process.env.HOME;

  if (!home || canonical(home) === realHome())
    throw new Error(
      'This test needs the temporary home the test preload makes, and this process has the real one. Run bun test from the repository root or from an app or package folder.',
    );
};
