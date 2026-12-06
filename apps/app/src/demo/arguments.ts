import { PortSchema } from '@visor/shared/network';

import { DEMO_PORT } from '~/lib/ports.server';
import { strictArguments } from '~/server/cli/arguments';

/** Stdout line matched by E2E, bench, and screenshot runners to discover the demo origin. */
export const demoBanner = (origin: string) => `Visor demo: ${origin}`;

/** Stdout line matched by E2E tests to wait until seeded work finishes. */
export const DEMO_IDLE = 'Visor demo is idle.';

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
  --slow-sites MS
                 Answer the phone's site list MS milliseconds late, to see it load.
  --sealed       Start no shell, project tool or Chrome for a request, and keep every directory
                 in the demo's own, for a demo another device reaches.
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
      'slow-sites': { type: 'string' },
      sealed: { type: 'boolean' },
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

  if (values.sealed && values['rex-fixture']) {
    throw new Error('A sealed demo reaches no Rex, so it serves no fixture Rex.');
  }

  const slowSites = Number(values['slow-sites'] ?? 0);

  if (!Number.isInteger(slowSites) || slowSites < 0) {
    throw new Error('The site list delay must be a whole number of milliseconds.');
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
    sealed: Boolean(values.sealed),
    port,
    now: isoTime(values.now),
    clock: isoTime(values.clock),
    slowSites,
  } as const;
};
