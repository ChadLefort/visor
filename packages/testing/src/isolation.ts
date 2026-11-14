import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, delimiter, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Tests run against a home, config and tools of their own. This guard holds every test process to
 * that, and the processes they start: every child carries the test's Git config, and its refusing
 * stand-ins ahead of any real CLI on its PATH, even where code built its env from scratch. It
 * refuses, and reports, a spawn of a real workplace or provider CLI, a child given the owner's real
 * home or Git config, a Bun child with no home, and a connection to anything but loopback. The bun
 * preload, the Playwright config (the runner and its workers) and the demo the end-to-end tests
 * start all install it. `Bun.$` starts its children natively, out of the guard's sight, so it's
 * held only by the test environment and refusing stand-ins it inherits; product code doesn't use it.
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
  claude: 'a model provider',
  codex: 'a model provider',
  pi: 'a model provider',
  dscacheutil: 'the OS account, which answers the real home',
  getent: 'the OS account, which answers the real home',
};

// Found on a child's PATH, these reach a real service; the system's own security and ssh are on
// every PATH, so those count only when started outright.
const ON_PATH = ['gh', 'jira', 'glab', 'op', 'docker', 'visor', 'claude', 'codex', 'pi'];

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

const canonical = (path: string) => {
  try {
    return realpathSync(path);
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

const accountHome = (spawnSync: typeof Bun.spawnSync) => {
  const uid = process.getuid?.();

  const command =
    process.platform === 'darwin'
      ? ['/usr/bin/dscacheutil', '-q', 'user', '-a', 'uid', String(uid)]
      : ['getent', 'passwd', String(uid)];

  try {
    const output = spawnSync(command, { env: { LC_ALL: 'C' } }).stdout.toString();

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

const remoteHost = (host: string | undefined) =>
  host !== undefined && host !== '' && !LOOPBACK.test(host) ? host : undefined;

const fetchHost = (input: unknown, init?: BunFetchRequestInit) => {
  // A Unix socket stays on this machine, whatever host the URL names.
  if (init?.unix) return undefined;

  const url =
    input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);

  try {
    const { protocol, hostname } = new URL(url);

    return /^(?:https?|wss?):$/.test(protocol) ? remoteHost(hostname) : undefined;
  } catch {
    return undefined;
  }
};

// `connect(port, host)`, `connect(path)` or `connect({ host, port, path })`, or those arguments as
// one array, which is how `net.connect`, `tls.connect` and `http` hand them to the socket.
const socketHost = (args: unknown[]): string | undefined => {
  const [first, second] = args;

  if (Array.isArray(first)) return socketHost(first);

  if (typeof first === 'object' && first !== null) {
    const options = first as { host?: string; hostname?: string; path?: string; unix?: string };

    // A Unix socket stays on this machine.
    if (options.path || options.unix) return undefined;

    return remoteHost(options.host ?? options.hostname ?? 'localhost');
  }

  if (typeof first === 'string' && !/^\d+$/.test(first)) return undefined;

  return remoteHost(typeof second === 'string' ? second : 'localhost');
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
};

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

const installGuard = (onViolation?: (message: string) => void): Isolation => {
  const spawn = Bun.spawn;
  const spawnSync = Bun.spawnSync;
  const realHome = accountHome(spawnSync);
  const carry = carriedFrom(process.env);
  const violations: string[] = [];

  const refuse = (messages: string[]) => {
    if (!messages.length) return;

    violations.push(...messages);

    for (const message of messages) onViolation?.(message);

    throw new Error(messages.join('\n'));
  };

  const checkSpawn = <Args extends unknown[]>(given: Args) => {
    const { command, env, cwd, args } = spawnArgs(given, carry);

    refuse(spawnProblems(command, env, realHome, cwd));

    return args;
  };

  const checkHost = (host: string | undefined, what: string) => {
    if (host) refuse([`Test isolation: ${what} reached ${host}; tests reach only loopback.`]);
  };

  Object.assign(Bun, {
    spawn: (...args: Parameters<typeof spawn>) => spawn(...checkSpawn(args)),
    spawnSync: (...args: Parameters<typeof spawnSync>) => spawnSync(...checkSpawn(args)),
  });

  const connect = Bun.connect;

  Object.assign(Bun, {
    connect: (options: Parameters<typeof connect>[0]) => {
      checkHost(socketHost([options]), 'Bun.connect');

      return connect(options);
    },
  });

  const fetch = globalThis.fetch;

  globalThis.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: BunFetchRequestInit) => {
      checkHost(fetchHost(input, init), 'fetch');

      return fetch(input, init);
    },
    fetch,
  );

  const WebSocket = globalThis.WebSocket;

  globalThis.WebSocket = class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      checkHost(fetchHost(url), 'WebSocket');
      super(url, protocols);
    }
  };

  // Every Node socket connects here: `net.connect`, `tls.connect`, `http` and `new Socket()` alike.
  const socketConnect = net.Socket.prototype.connect as (...args: unknown[]) => net.Socket;

  Object.assign(net.Socket.prototype, {
    connect(this: net.Socket, ...args: unknown[]) {
      checkHost(socketHost(args), 'a socket');

      return socketConnect.apply(this, args);
    },
  });

  return { takeViolations: () => violations.splice(0) };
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

/** What a test process's environment needs so its children read no real config. */
export const testEnvironment = (home: string, refusing: string) => ({
  PATH: `${refusing}${delimiter}${process.env.PATH ?? ''}`,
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
 * What the owner may export for his own visor: `VISOR_CLI_PATH`, which Visor runs in place of the
 * checkout's, and `VISOR_CLI_ENTRY` and `VISOR_CLI_OUT`, which `cli:build` builds. A test process
 * unsets them, so neither it nor anything it starts runs or builds his visor; a test that wants one
 * passes it.
 */
const OWNER_CLI = ['VISOR_CLI_PATH', 'VISOR_CLI_ENTRY', 'VISOR_CLI_OUT'];

/** Unsets the owner's own visor in `env`, by default this process's, which children inherit. */
export const forgetOwnerCli = (env: Env = process.env) => {
  for (const name of OWNER_CLI) delete env[name];
};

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
    forgetOwnerCli();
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

  if (!home || canonical(home) === canonical(userInfo().homedir))
    throw new Error(
      'This test needs the temporary home the test preload makes, and this process has the real one. Run bun test from the repository root or from an app or package folder.',
    );
};
