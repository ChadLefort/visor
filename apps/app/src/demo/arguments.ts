import { PortSchema } from '@visor/shared/network';

import { DEMO_PORT } from '@/lib/ports.server';
import { strictArguments } from '@/server/cli/arguments';

/** What the demo prints once it's serving, which the bench waits for. */
export const demoBanner = (origin: string) => `Visor demo: ${origin}`;

/**
 * What the demo prints once its seeded tickets and chats have all finished their scripted work, which
 * the end-to-end tests wait for.
 */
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
  --no-jira      Leave Jira intake off, so nothing polls in the background.
  -h, --help     Show this help.`;

const isoTime = (value: string | undefined) => {
  const time = value === undefined ? undefined : Date.parse(value);

  if (Number.isNaN(time)) throw new Error('The time must be an ISO date and time.');

  return time;
};

/** The demo's options, or only `help` when it should print its usage and stop. */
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
      'no-jira': { type: 'boolean' },
      'no-chrome': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    invalid: 'Invalid demo options.',
    unknown: 'Unknown demo option.',
  });

  if (values.help) return { help: true } as const;

  const port = values.port === undefined ? DEMO_PORT : Number(values.port);

  if (port !== 0 && !PortSchema.safeParse(port).success)
    throw new Error('The port must be a number from 0 to 65535.');

  return {
    help: false,
    open: !values['no-open'],
    fresh: Boolean(values.fresh),
    desktop: Boolean(values.desktop),
    linked: Boolean(values.linked),
    jira: !values['no-jira'],
    chrome: !values['no-chrome'],
    port,
    now: isoTime(values.now),
    clock: isoTime(values.clock),
  } as const;
};
