import { describe, expect, test } from 'bun:test';

import { createErrorReporter, type Reporting } from './reporter';
import { errorReportsState } from './status';

type Options = {
  dsn: string;
  beforeSend: (event: Record<string, unknown>) => Record<string, unknown>;
  beforeBreadcrumb: () => null;
  integrations: unknown[];
} & Record<string, unknown>;

// Stands in for @sentry/bun, which loading is what these tests count.
const fakeSentry = () => {
  const sent: { error?: Error; message?: string; tags: Record<string, string> }[] = [];
  const calls = { loads: 0, closes: 0, inits: [] as Options[] };
  const integration = () => ({ name: 'integration' });

  const sentry = {
    initWithoutDefaultIntegrations: (options: Options) => void calls.inits.push(options),
    close: async () => void (calls.closes += 1),
    eventFiltersIntegration: integration,
    linkedErrorsIntegration: integration,
    dedupeIntegration: integration,
    onUncaughtExceptionIntegration: integration,
    onUnhandledRejectionIntegration: integration,
    withScope: (run: (scope: unknown) => void) => {
      const tags: Record<string, string> = {};

      sent.push({ tags });
      run({ setTag: (name: string, value: string) => (tags[name] = value), setLevel: () => {} });
    },
    captureException: (error: Error) => void (sent.at(-1)!.error = error),
    captureMessage: (message: string) => void (sent.at(-1)!.message = message),
  };

  return {
    calls,
    sent,
    load: async () => {
      calls.loads += 1;

      return sentry as never;
    },
  };
};

const DSN = 'https://abc@o1.ingest.sentry.io/2';
const report = { category: 'visor.test', level: 'error', template: 'It broke: {why}' } as const;
const ENV = { VISOR_SENTRY_DSN_SERVER: DSN };
const build = { name: 'x', release: false };

// What the backend would apply for these settings, with the given stand-in for Sentry's code.
const reportingFor = (
  enabled: boolean,
  env: NodeJS.ProcessEnv,
  load: Reporting['load'],
): Reporting | undefined => {
  const { server } = errorReportsState(enabled, build, env);

  return server && { ...server, load };
};

describe('while reports are off', () => {
  const cases: [string, boolean, NodeJS.ProcessEnv][] = [
    ['the setting is off', false, ENV],
    ['the build has no Sentry address', true, {}],
    ['DO_NOT_TRACK is set', true, { ...ENV, DO_NOT_TRACK: '1' }],
    ['DISABLE_ERROR_REPORTING is set', true, { ...ENV, DISABLE_ERROR_REPORTING: '1' }],
  ];

  test.each(cases)(
    'Sentry is never loaded and nothing is sent when %s',
    async (_name, enabled, env) => {
      const sentry = fakeSentry();
      const reporter = createErrorReporter();

      await reporter.apply(reportingFor(enabled, env, sentry.load));
      reporter.capture({ ...report, error: new Error('boom') });

      expect(sentry.calls.loads).toBe(0);
      expect(sentry.sent).toEqual([]);
    },
  );
});

test('turning reports on loads Sentry once, errors only, and turning them off stops sending', async () => {
  const sentry = fakeSentry();
  const reporter = createErrorReporter();
  const reportsOn = reportingFor(true, ENV, sentry.load);

  await reporter.apply(reportsOn);
  await reporter.apply(reportsOn);

  expect(sentry.calls.loads).toBe(1);
  expect(sentry.calls.inits).toHaveLength(1);

  const [options] = sentry.calls.inits;

  expect(options).toMatchObject({
    dsn: DSN,
    release: 'visor@x',
    environment: 'development',
    maxBreadcrumbs: 0,
  });
  expect(options).not.toHaveProperty('tracesSampleRate');
  expect(options).not.toHaveProperty('profilesSampleRate');
  expect(options?.beforeBreadcrumb()).toBeNull();
  expect(options?.integrations).toHaveLength(5);

  reporter.capture({ ...report, error: new Error('boom') });
  reporter.capture(report);

  expect(sentry.sent.map(({ error, message }) => error?.message ?? message)).toEqual([
    'boom',
    'It broke: {why}',
  ]);
  expect(sentry.sent[0]?.tags).toEqual({ logger: 'visor.test' });

  await reporter.apply(undefined);
  reporter.capture(report);

  expect(sentry.calls.closes).toBe(1);
  expect(sentry.sent).toHaveLength(2);

  await reporter.apply(reportsOn);
  reporter.capture(report);

  expect(sentry.calls.loads).toBe(1);
  expect(sentry.sent).toHaveLength(3);
});

test('the daemon and the server bundle share one reporter, so the log sink reaches the one that runs', async () => {
  // Another query makes the module load again, as the daemon's and the bundle's copies are.
  const copy = (name: string): Promise<typeof import('./reporter')> =>
    import(`./reporter.ts?${name}`);

  const [daemon, bundle] = await Promise.all([copy('daemon'), copy('bundle')]);

  expect(daemon.createErrorReporter).not.toBe(bundle.createErrorReporter);
  expect(daemon.errorReporter).toBe(bundle.errorReporter);
});

test('what Sentry would send is scrubbed first', async () => {
  const sentry = fakeSentry();

  await createErrorReporter().apply(reportingFor(true, ENV, sentry.load));

  const sent = sentry.calls.inits[0]?.beforeSend({
    exception: { values: [{ value: "open '/Users/person/notes.md'" }] },
    request: { url: 'http://localhost/api?q=1' },
    breadcrumbs: [{ message: 'typed words' }],
  });

  expect(JSON.stringify(sent)).toBe('{"exception":{"values":[{"value":"open <text>"}]}}');
});

test('a Sentry that fails to load leaves reports off without throwing', async () => {
  const reporter = createErrorReporter();

  await reporter.apply(
    reportingFor(true, ENV, async () => {
      throw new Error('no such module');
    }),
  );
  reporter.capture({ ...report, error: new Error('boom') });
});
