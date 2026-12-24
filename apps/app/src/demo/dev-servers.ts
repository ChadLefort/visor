import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { resolveTheme } from '@visor/shared/appearance/themes';
import type { Appearance } from '@visor/shared/appearance/themes';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createRexBridge } from '~/server/rex/bridge';
import { rexFixture, threeTerminals } from '~/server/rex/bridge.fixture';
import type { Play } from '~/server/rex/bridge.fixture';
import { createRexRoutes } from '~/server/rex/route';
import { createTerminalChatService } from '~/server/terminal-chat/service';
import { createAgentLauncher } from '~/server/terminals/agents';

import { createPlayedBtop } from './played-btop';
import { createPlayedTerminal } from './played-terminal';

const DIM = '\u001b[2m';
const GREEN = '\u001b[32m';
const CYAN = '\u001b[36m';
const RED = '\u001b[1;31m';
const RESET = '\u001b[0m';

const BACK_END = [
  `${GREEN}❯${RESET} bun run dev:api`,
  '',
  `  Chamber API on ${CYAN}http://localhost:4000${RESET}`,
  '',
];

type Request = [method: string, path: string, status: number, ms: number];

const REQUESTS: Request[] = [
  ['GET', '/api/chambers', 200, 4],
  ['GET', '/api/chambers/04', 200, 2],
  ['POST', '/api/cleaning', 201, 11],
  ['GET', '/api/subjects/chell', 200, 6],
  ['GET', '/api/chambers', 304, 1],
  ['GET', '/api/turrets/16', 200, 9],
  ['PATCH', '/api/chambers/07', 200, 14],
  ['GET', '/api/chambers/07', 200, 3],
  ['GET', '/api/tests/today', 200, 18],
  ['GET', '/api/chambers/09', 200, 2],
  ['POST', '/api/tests/04/minutes', 201, 7],
  ['GET', '/api/chambers', 200, 5],
  ['GET', '/api/subjects', 200, 12],
  ['GET', '/api/tests/04', 200, 3],
  ['PUT', '/api/lights/21', 204, 8],
  ['GET', '/api/turrets/21', 200, 2],
  ['GET', '/api/tests/today', 200, 16],
];

// Already there when somebody looks, and the pause before each one after.
const EARLIER = 4;
const PAUSES_MS = [480, 590, 430, 560, 520];

const requestLine = ([method, path, status, ms]: Request) =>
  `${method.padEnd(5)} ${path.padEnd(22)} ${GREEN}${status}${RESET} ${DIM}${String(ms).padStart(4)}ms${RESET}`;

const NO_CAKE = `${RED}ERROR chamber 09: oven timed out, no cake${RESET}`;
const CAKE_POSTED = `${GREEN}${requestLine(['POST', '/api/chambers/09/cake', 201, 38])}${RESET}`;

const RESTART = 'bun run oven:restart';
const RESTARTING_MS = 700;

const RESTARTED = [
  'Restarting cake-oven...\r\n',
  `${GREEN}Cake delivered to chamber 09${RESET}\r\n`,
];

/** A terminal that keeps what was printed, for whoever opens it later. */
const playedScreen = (greeting: string[] = []) => {
  const listeners = new Set<(text: string) => void>();
  let screen = greeting.map((line) => `${line}\r\n`).join('');

  const print = (text: string) => {
    screen += text;

    for (const listener of listeners) listener(text);
  };

  const play: Play = (show) => {
    show(screen);
    listeners.add(show);

    return () => listeners.delete(show);
  };

  return { play, print, watched: () => listeners.size > 0 };
};

const hooks = () => ({ streams: new Set<() => void>(), authorized: async () => true });

/** Just the Rex part of another machine's Visor, for an app that shows its sessions. */
const serveRex = (socket: string) =>
  Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: mountRoutes(
      '/api',
      createRexRoutes(
        createRexBridge(socket),
        hooks,
        createAgentLauncher({
          projects: async () => [],
          directoryOf: () => undefined,
          find: () => undefined,
        }),
        createTerminalChatService(),
        async () => false,
        () => [],
      ),
    ).fetch,
  });

type Appearances = {
  read: () => Promise<Appearance>;
  watch: (changed: () => void) => () => void;
};

const playApi = () => {
  let cakeMissing = true;
  let at = 0;

  // Every third line is about the cake, and nothing once there is one.
  const nextLine = () => {
    at += 1;

    if (at % 3 === 0) return cakeMissing ? NO_CAKE : undefined;

    const request = REQUESTS[(at - Math.ceil(at / 3)) % REQUESTS.length];

    return request && requestLine(request);
  };

  const earlier = Array.from({ length: EARLIER }, nextLine).filter((line) => line !== undefined);
  const api = playedScreen([...BACK_END, ...earlier]);

  // Requests only come in while somebody looks, so the pane never fills up before.
  const serve = () => {
    const line = api.watched() ? nextLine() : undefined;

    if (line) api.print(`${line}\r\n`);

    timer = setTimeout(serve, PAUSES_MS[at % PAUSES_MS.length]);
  };

  let timer = setTimeout(serve, PAUSES_MS[0]);

  return {
    play: api.play,
    postCake: () => {
      cakeMissing = false;
      api.print(`${CAKE_POSTED}\r\n`);
    },
    stop: () => clearTimeout(timer),
  };
};

type Played = {
  btop: ReturnType<typeof createPlayedBtop>;
  api: { play: Play };
  shell: { play: Play };
  typing: ReturnType<typeof createPlayedTerminal>;
};

const playedRex = async (home: string, { btop, api, shell, typing }: Played) => {
  const { blocks, view } = threeTerminals('chambers', 'kitchen', ['btop', 'api', 'shell']);
  const cwd = join(home, 'development', 'test-chambers');

  await mkdir(home, { recursive: true });

  return rexFixture({
    within: home,
    view,
    plays: { [blocks[0]]: btop.play, [blocks[1]]: api.play, [blocks[2]]: shell.play },
    typed: (block, data) => {
      if (block === blocks[2]) typing.type(data);
    },
    sized: (block, size) => {
      if (block === blocks[0]) btop.sized(size);
    },
    processes: {
      [blocks[0]]: { cwd, name: 'btop', argv0: 'btop' },
      [blocks[1]]: { cwd, name: 'bun', argv0: 'bun' },
      [blocks[2]]: { cwd, name: 'zsh', argv0: 'zsh' },
    },
    titles: { [blocks[0]]: 'btop', [blocks[1]]: 'api', [blocks[2]]: 'shell' },
    statuses: {},
  });
};

/**
 * Another machine's Rex with one session: btop, the site's API and a shell, all three played. An oven
 * is stuck and chamber 09 gets no cake, until somebody restarts the oven in the shell.
 */
export const startDemoDevServers = async (
  home: string,
  appearance: Appearances,
  cakeDelivered: () => void,
) => {
  let theme = resolveTheme(await appearance.read());

  const stopWatching = appearance.watch(() => {
    void appearance.read().then((next) => {
      theme = resolveTheme(next);
    });
  });

  const btop = createPlayedBtop(() => theme);
  const api = playApi();
  const shell = playedScreen();

  const typing = createPlayedTerminal(shell.print, {
    commands: { [RESTART]: RESTARTED },
    stepMs: RESTARTING_MS,
    ran: (command) => {
      if (command !== RESTART) return;

      btop.restartOven();
      api.postCake();
      cakeDelivered();
    },
  });

  typing.start();

  const rex = await playedRex(home, { btop, api, shell, typing });
  const server = serveRex(rex.socket);

  return {
    socket: rex.socket,
    url: server.url.origin,
    [Symbol.asyncDispose]: async () => {
      api.stop();
      btop.stop();
      stopWatching();
      await server.stop(true);
      await rex[Symbol.asyncDispose]();
    },
  };
};
