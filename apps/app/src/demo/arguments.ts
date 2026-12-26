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
                 each list to scroll a while, as the Mac bench's list steps do, and 60 containers
                 on the server atlas.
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
  --needs-story  Leave four things in Needs you: a publish, failing checks, a ticket that passed
                 QA and a question. Each goes once it's handled. Needs --sealed.
  --split-parts  With --linked and --open-ticket, link a second machine, devbox, beside mac-mini.
                 Ask a new chat to "Split this: the e2e tests on mac-mini, a load test on devbox, the
                 fix here." The heavy parts go to the machines, and all three hand back.
  --council-story
                 Add a chat whose council waits to start: two models read the chamber board and a
                 third checks them, which leaves one finding to fix.
  --e2e-tests    With --linked, name the second machine mac-mini and have it answer a chat that asks
                 it to "run my e2e tests".
  --vm-chat      Start a chat about the oven in a VM of its own. Tell it, or a new chat in a VM, to
                 "Try the free-cake package." The package goes after your keys, finds none and
                 gets taken out again. Needs --sealed.
  --sidebar-story
                 Fill the sidebar: a third project, an icon and a color for each, short chat titles,
                 one chat that keeps working and nothing snoozed. Needs --sealed.
  --tokens-per-second N
                 Write the scripted answers at this pace instead of 400, as a model would.
  -h, --help     Show this help.`;

const isoTime = (value: string | undefined) => {
  const time = value === undefined ? undefined : Date.parse(value);

  if (Number.isNaN(time)) throw new Error('The time must be an ISO date and time.');

  return time;
};

const paceOf = (value: string | undefined) => {
  const pace = value === undefined ? undefined : Number(value);

  if (pace !== undefined && !(pace > 0)) {
    throw new Error('The tokens per second must be a number above 0.');
  }

  return pace;
};

const portOf = (value: string | undefined, name: string, least: 0 | 1) => {
  const port = value === undefined ? undefined : Number(value);

  if (port !== undefined && !(least === 0 && port === 0) && !PortSchema.safeParse(port).success) {
    throw new Error(`The ${name} must be a number from ${least} to 65535.`);
  }

  return port;
};

type StoryFlag = 'needs-story' | 'vm-chat' | 'e2e-tests' | 'split-parts' | 'sidebar-story';

type NeededFlag = 'sealed' | 'linked' | 'open-ticket';

const NEEDED: [flag: StoryFlag, others: NeededFlag[], message: string][] = [
  ['needs-story', ['sealed'], 'The needs story plays its commands, so it needs --sealed.'],
  ['vm-chat', ['sealed'], 'A chat in a VM plays its commands, so it needs --sealed.'],
  ['sidebar-story', ['sealed'], 'The sidebar story plays its commands, so it needs --sealed.'],
  ['e2e-tests', ['linked'], 'Tests on another machine need --linked.'],
  [
    'split-parts',
    ['linked', 'open-ticket'],
    'Splitting over machines needs --linked and --open-ticket.',
  ],
];

const checkTogether = (
  values: Partial<Record<StoryFlag | NeededFlag | 'rex-fixture', boolean>>,
) => {
  if (values.sealed && values['rex-fixture']) {
    throw new Error('A sealed demo reaches no Rex, so it serves no fixture Rex.');
  }

  for (const [flag, others, message] of NEEDED) {
    if (values[flag] && !others.every((other) => values[other])) throw new Error(message);
  }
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
      'needs-story': { type: 'boolean' },
      'split-parts': { type: 'boolean' },
      'council-story': { type: 'boolean' },
      'e2e-tests': { type: 'boolean' },
      'vm-chat': { type: 'boolean' },
      'sidebar-story': { type: 'boolean' },
      'tokens-per-second': { type: 'string' },
      'site-port': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    invalid: 'Invalid demo options.',
    unknown: 'Unknown demo option.',
  });

  if (values.help) return { help: true } as const;

  checkTogether(values);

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
    needsStory: Boolean(values['needs-story']),
    splitParts: Boolean(values['split-parts']),
    councilStory: Boolean(values['council-story']),
    e2eTests: Boolean(values['e2e-tests']),
    vmChat: Boolean(values['vm-chat']),
    sidebarStory: Boolean(values['sidebar-story']),
    tokensPerSecond: paceOf(values['tokens-per-second']),
    sitePort: portOf(values['site-port'], 'site port', 1),
    port: portOf(values.port, 'port', 0) ?? DEMO_PORT,
    now: isoTime(values.now),
    clock: isoTime(values.clock),
  } as const;
};
