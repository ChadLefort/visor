import { DEMO_PORT, PortSchema } from '@visor/shared/network';

import { strictArguments } from '~/server/cli/arguments';

import { LONG_LIST_ROWS } from './long-lists';

export const DEMO_USAGE = `Usage: bun run dev:demo [options]

Starts a temporary Visor with a scripted model and fixture data. Ctrl-C deletes its data.

Options:
  --no-open      Don't open an app tab; run the browser-tool Chrome headless.
  --fresh        Show first-run setup with no seeded data.
  --port PORT    Use another port to run beside an existing demo (default ${DEMO_PORT}),
                 or 0 for one the system picks, printed on the line it serves at.
  --desktop      Wait for the desktop app instead of starting the demo Chrome.
  --no-chrome    Start no Chrome for the browser tools.
  --now TIME     Seed the calendar and todos around this ISO time instead of now.
  --clock TIME   Run the demo's clock from this ISO time, and seed around it.
  --linked       Link a stand-in second Visor, GLaDOS, that hand-offs report back from.
  --rex-fixture  Serve a fixture Rex with one session from the demo's own process, its first
                 pane running Claude Code over a transcript in the demo's home, as the Visor
                 the iPhone reaches for GLaDOS in its linked pane tests.
  --no-jira      Leave Jira intake off, so nothing polls in the background.
  --long-chat    Add a chat with 300 turns of tool calls and replies, as the iPhone bench opens.
  --heavy-chat   Add a chat with 60 rounds of photos, screenshots, diffs and tool calls. Ask it
                 to "run the next pass on the chamber board" and it adds more, one by one.
  --shaped-chats Add four made-up chats told in the shape of long real ones, a study chat of 300
                 entries, a ticket chat of 1,100 with about 100 pictures, which take a pass too,
                 and two ticket runs of 2,200 and 3,400 entries.
  --long-lists   Add ${LONG_LIST_ROWS} archived chats, todos, Jira tickets, pull requests and files, enough for
                 each list to scroll a while, as the Mac bench's list steps do.
  --terminal-colors
                 Add a chat whose commands print in terminal colors: bun test, git diff and ls.
  --code-files   Add a web client to the demo project, with files of every kind the editor opens:
                 TSX, JSON, SVG, PNG and Markdown, as the Mac editor check opens them.
  --real-chat DIR
                 Add the chat bun run bench:export-chat wrote to DIR, which takes a pass too.
  --production DIR
                 Serve this production build, as the desktop app does, instead of Vite's dev
                 server.
  --sealed       Start no shell, project tool or Chrome for a request, and keep every directory
                 in the demo's own, for a demo another device reaches.
  --site-port PORT
                 Serve the demo project's page on this port, so its address stays the same.
  --played-terminal
                 In a sealed demo, start terminals at an empty prompt that shows what's typed and
                 plays a recorded bun test, for recording the app.
  --dev-servers  Serve another machine's Rex whose one window runs btop, an API and a shell. All are
                 played, so a sealed demo has them too.
  --open-ticket  Leave TEST-436 on the Jira board with no run. Its board is on the demo site, at
                 chamber-board.localhost, and shows what its agent does once it's started.
  --tokens-per-second N
                 Write the scripted answers at this pace instead of 400, as a model would.
  -h, --help     Show this help.`;

const isoTime = (value: string | undefined) => {
  const time = value === undefined ? undefined : Date.parse(value);

  if (Number.isNaN(time)) throw new Error('The time must be an ISO date and time.');

  return time;
};

export const demoArguments = (args: string[]) => {
  const { values } = strictArguments({
    args,
    options: {
      'no-open': { type: 'boolean' },
      fresh: { type: 'boolean' },
      port: { type: 'string' },
      desktop: { type: 'boolean' },
      now: { type: 'string' },
      clock: { type: 'string' },
      linked: { type: 'boolean' },
      'rex-fixture': { type: 'boolean' },
      'no-jira': { type: 'boolean' },
      'no-chrome': { type: 'boolean' },
      'long-chat': { type: 'boolean' },
      'heavy-chat': { type: 'boolean' },
      'shaped-chats': { type: 'boolean' },
      'long-lists': { type: 'boolean' },
      'terminal-colors': { type: 'boolean' },
      'code-files': { type: 'boolean' },
      'real-chat': { type: 'string' },
      production: { type: 'string' },
      sealed: { type: 'boolean' },
      'played-terminal': { type: 'boolean' },
      'dev-servers': { type: 'boolean' },
      'open-ticket': { type: 'boolean' },
      'tokens-per-second': { type: 'string' },
      'site-port': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    invalid: 'Invalid demo options.',
    unknown: 'Unknown demo option.',
  });

  if (values.help) return { help: true } as const;

  const port = values.port === undefined ? DEMO_PORT : Number(values.port);

  if (port !== 0 && !PortSchema.safeParse(port).success) {
    throw new Error('The port must be a number from 0 to 65535.');
  }

  const sitePort = values['site-port'] === undefined ? undefined : Number(values['site-port']);

  if (sitePort !== undefined && !PortSchema.safeParse(sitePort).success) {
    throw new Error('The site port must be a number from 1 to 65535.');
  }

  const pace = values['tokens-per-second'];
  const tokensPerSecond = pace === undefined ? undefined : Number(pace);

  if (tokensPerSecond !== undefined && !(tokensPerSecond > 0)) {
    throw new Error('The tokens per second must be a number above 0.');
  }

  if (values.sealed && values['rex-fixture']) {
    throw new Error('A sealed demo reaches no Rex, so it serves no fixture Rex.');
  }

  return {
    help: false,
    open: !values['no-open'],
    fresh: Boolean(values.fresh),
    desktop: Boolean(values.desktop),
    linked: Boolean(values.linked),
    rexFixture: Boolean(values['rex-fixture']),
    jira: !values['no-jira'],
    chrome: !values['no-chrome'],
    longChat: Boolean(values['long-chat']),
    heavyChat: Boolean(values['heavy-chat']),
    shapedChats: Boolean(values['shaped-chats']),
    longLists: Boolean(values['long-lists']),
    terminalColors: Boolean(values['terminal-colors']),
    codeFiles: Boolean(values['code-files']),
    realChat: values['real-chat'],
    production: values.production,
    sealed: Boolean(values.sealed),
    playedTerminal: Boolean(values['played-terminal']),
    devServers: Boolean(values['dev-servers']),
    openTicket: Boolean(values['open-ticket']),
    tokensPerSecond,
    sitePort,
    port,
    now: isoTime(values.now),
    clock: isoTime(values.clock),
  } as const;
};
