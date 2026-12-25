import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';

import { ROOT } from '../repo';
import { BENCH_APP, bytesIn, env, OPTIMIZED, xcodebuild } from './bench-build';
import { servePage } from './bench-page';
import {
  buildEditorCheckHelper,
  editorCheckBlocked,
  frontmostApp,
  restoreFront,
  screenRoom,
  serveEditorCheck,
} from './editor-check';
import { installCefIntoApp } from './ios-cef';
import { linkGhostty } from './ios-ghostty';
import { exitOnSignal, keptDerivedData, MAC_SIGNING } from './xcode';

const DERIVED = keptDerivedData(`visor-mac-bench-${basename(ROOT)}`);
const APP = join(DERIVED, 'test/Build/Products/Debug/VisorMac.app');
const RELEASE = join(DERIVED, 'release/Build/Products/Release/VisorMac.app');

// oxlint-disable-next-line visor/comments -- menu bar height on a 2560x1440 display
// The owner's display is 2560x1440, which leaves this under the menu bar.
const LARGEST_WINDOW = { width: 2560, height: 1410 };
const ITERATIONS = 5;

const SUITES = [
  'frames',
  'shaped',
  'places',
  'lists',
  'panes',
  'code',
  'busy',
  'sidebars',
  'chats',
  'layout',
  'glass',
  'menus',
  'settings',
  'servers',
  'diffs',
  'writing',
  'mentions',
  'editor',
] as const;

const OWN_DEMOS = new Set<string>(['lists', 'sidebars', 'servers', 'diffs', 'editor']);

// oxlint-disable-next-line visor/comments -- the scenario checks what pages are told and measures nothing
/** Checks rather than measures, so it runs only when named. */
const NAMED_ONLY = 'browser-media';

const SCENARIOS = [
  'launch',
  'fresh',
  'idle',
  'browse',
  'busy-launch',
  'relaunch',
  'visits',
  'navigation',
  'busy-navigation',
  'soak',
  'browser',
  'browser-unblocked',
  NAMED_ONLY,
  ...SUITES,
] as const;

const VISIT_LAUNCHES = 3;

// Two chats side by side, saved as the panes to open again.
const SAVED_PANES = 2;

type Scenario = (typeof SCENARIOS)[number];

// oxlint-disable-next-line visor/comments -- Swift treats warnings as errors per target, not per file
// A warning in code the bench doesn't own mustn't stop it measuring, and Swift fails on warnings
// for a whole target or none, so the bench reads its own files' warnings from the log instead.
const MEASURE_ONLY = ['SWIFT_TREAT_WARNINGS_AS_ERRORS=NO'];

const OWN_FILES = [
  '/apps/macos/VisorMac/Bench/',
  '/packages/apple/VisorKit/Sources/VisorKit/Client/RequestTally.swift',
];

const failOwnWarnings = (log: string) => {
  const own = new Set(
    log
      .split('\n')
      .filter(
        (line) => line.includes(': warning: ') && OWN_FILES.some((path) => line.includes(path)),
      ),
  );

  if (own.size) throw new Error(`The bench's own code has warnings:\n${[...own].join('\n')}`);
};

const build = () => {
  // oxlint-disable-next-line visor/comments -- xcodebuild fails validating an app that already holds a packaged Chromium framework
  // The last build's app has Chromium in it, which Xcode won't build over.
  rmSync(APP, { recursive: true, force: true });

  const log = xcodebuild('VisorMac', 'build', [
    '-configuration',
    'Debug',
    '-destination',
    'platform=macOS',
    '-derivedDataPath',
    join(DERIVED, 'test'),
    ...BENCH_APP,
    ...OPTIMIZED,
    ...MAC_SIGNING,
    // oxlint-disable-next-line visor/comments -- hardened runtime library validation rejects frameworks signed by another team
    // A build signed without a team can't load the frameworks signed with one under the hardened
    // runtime, which the bench's build goes without.
    'ENABLE_HARDENED_RUNTIME=NO',
    ...MEASURE_ONLY,
  ]);

  failOwnWarnings(log);
  xcodebuild('VisorMac', 'build', [
    '-configuration',
    'Release',
    '-destination',
    'generic/platform=macOS',
    '-derivedDataPath',
    join(DERIVED, 'release'),
    'CODE_SIGNING_ALLOWED=NO',
    ...MEASURE_ONLY,
  ]);
};

const read = (command: string[]) => {
  const ran = Bun.spawnSync(command, { env, stdout: 'pipe', stderr: 'pipe' });

  if (ran.exitCode !== 0) {
    throw new Error(`${command[0]} failed: ${ran.stderr.toString().trim()}`);
  }

  return ran.stdout.toString().trim();
};

const built = (key: string) =>
  read(['/usr/libexec/PlistBuddy', '-c', `Print :${key}`, join(APP, 'Contents/Info.plist')]);

const benchIdentity = () => {
  if (read(['codesign', '-d', '--entitlements', '-', '--xml', APP]).includes('security.device')) {
    throw new Error(`${APP} may ask macOS for the microphone or camera. Run the build step again.`);
  }

  const identity = { id: built('CFBundleIdentifier'), keychain: built('VisorKeychainService') };

  if (!identity.id.includes('.bench.') || !identity.keychain.includes('bench')) {
    throw new Error(`${APP} is ${identity.id}, not Visor Bench. Run the build step first.`);
  }

  return identity;
};

type Identity = ReturnType<typeof benchIdentity>;

type Run = {
  server: string;
  chat: string;
  heavyChat: string;
  out: string;
  scenarios: readonly Scenario[];
  shaped: string;
  busy: { layout: string; stream: string; chat: string };
  page: string;
};

const windowSize = (helper: string) => {
  const { width, height } = screenRoom(helper);

  return `${Math.min(width, LARGEST_WINDOW.width)}x${Math.min(height, LARGEST_WINDOW.height)}`;
};

type Relaunched = 'chat' | 'panes';

type Launch = {
  run: Run;
  scratch: string;
  fresh: string;
  window: string;
  bundle: string;
  helper: string;
};

const served = async (scenario: string, helper: string, out: string, exited: Promise<unknown>) => {
  if (scenario !== 'editor') return;

  const front = frontmostApp(helper);

  try {
    await serveEditorCheck(helper, out, exited);
  } finally {
    restoreFront(helper, front);
  }
};

const LAUNCH_MS = 1_200_000;

// oxlint-disable-next-line visor/comments -- other agents may run separate VisorMac instances on this Mac
// The app each launch started, from the file it writes its process id to: other agents may run their
// own copies of the app on this Mac, which the bench never touches.
const launched = new Set<number>();

const quitApps = () => {
  if (launched.size) {
    Bun.spawnSync(['kill', '-KILL', ...[...launched].map(String)], {
      stdout: 'ignore',
      stderr: 'ignore',
    });
  }

  launched.clear();
};

const watchPid = async (out: string, exited: Promise<unknown>) => {
  let running = true;

  void exited.then(() => {
    running = false;
  });

  while (running && !(await Bun.file(`${out}.pid`).exists())) await Bun.sleep(100);

  if (running) launched.add(Number(await Bun.file(`${out}.pid`).text()));
};

const busyLayout = (scenario: string, { busy }: Run) =>
  scenario.startsWith('busy')
    ? [
        '-openPanes',
        busy.layout,
        '-paneWorkspaces',
        'Busy,Second',
        '-VisorBenchStreamKey',
        busy.stream,
      ]
    : [];

const left = (chats: number) => ['-VisorBenchChatsShown', String(chats)];

const RELAUNCHES: Record<Relaunched, (run: Run) => { leave: string[]; open: string[] }> = {
  chat: () => ({ leave: left(1), open: left(1) }),
  panes: ({ busy }) => {
    const open = [...left(SAVED_PANES), '-keepPanes', 'YES'];

    return {
      leave: [...open, '-openPanes', `row(/chat/${busy.chat}*,/chat/${busy.stream})`],
      open,
    };
  },
};

const target = (scenario: string, { run }: Launch) => [
  '-VisorServer',
  run.server,
  '-VisorBenchChat',
  run.chat,
  '-VisorBenchHeavyChat',
  run.heavyChat,
  '-VisorBenchShaped',
  run.shaped,
  '-VisorBenchPage',
  run.page,
  '-windowGlass',
  'regular',
  ...busyLayout(scenario, run),
];

const FLOAT_MS = 20_000;

// oxlint-disable-next-line visor/comments -- AeroSpace tiles every new window unless its CLI floats it
// AeroSpace, a tiling window manager, tiles each new window to a share of the screen unless its
// command line floats it, after which the app takes the size it asks for. Floating a window again
// moves it back to where AeroSpace last floated it, so each is floated once.
const floatWindows = async (bundle: string, exited: Promise<unknown>) => {
  if (!Bun.which('aerospace')) return;

  let running = true;
  const floated = new Set<string>();

  void exited.then(() => {
    running = false;
  });

  for (const deadline = Date.now() + FLOAT_MS; running && Date.now() < deadline;) {
    const listed = Bun.spawnSync(
      ['aerospace', 'list-windows', '--all', '--format', '%{window-id}|%{app-bundle-id}'],
      { stdout: 'pipe', stderr: 'ignore' },
    );

    for (const line of listed.stdout.toString().split('\n')) {
      const [window, owner] = line.split('|');

      if (owner === bundle && !floated.has(window)) {
        floated.add(window);
        Bun.spawnSync(['aerospace', 'layout', '--window-id', window, 'floating'], {
          stdout: 'ignore',
          stderr: 'ignore',
        });
      }
    }

    await Bun.sleep(200);
  }
};

const launch = async (scenario: string, context: Launch, extra: string[] = []) => {
  const out = join(context.scratch, `${scenario}-${crypto.randomUUID()}.json`);

  // oxlint-disable-next-line visor/comments -- macOS only brings an app forward when launched through LaunchServices
  // Through LaunchServices, as the Dock launches it: macOS brings an app to the front only then.
  const app = Bun.spawn(
    [
      'open',
      '-n',
      '-W',
      '-a',
      APP,
      '--args',
      ...target(scenario, context),
      ...extra,
      '-VisorBench',
      scenario,
      '-VisorBenchOut',
      out,
      '-captureFrame',
      context.window,
      '-VisorFresh',
      context.fresh,
      '-ApplePersistenceIgnoreState',
      'YES',
    ],
    { stdout: 'ignore', stderr: 'ignore' },
  );

  const late = setTimeout(quitApps, LAUNCH_MS);

  try {
    await Promise.all([
      app.exited,
      floatWindows(context.bundle, app.exited),
      watchPid(out, app.exited),
      served(scenario, context.helper, out, app.exited),
    ]);
  } finally {
    clearTimeout(late);
    launched.clear();
  }

  if (!(await Bun.file(out).exists())) {
    throw new Error(`Visor Bench wrote nothing for its ${scenario} script.`);
  }

  const report: unknown = await Bun.file(out).json();

  if (typeof report === 'object' && report !== null && 'failure' in report) {
    throw new Error(`Visor Bench's ${scenario} script failed: ${String(report.failure)}`);
  }

  return report;
};

const repeated = async (times: number, launchOnce: () => Promise<unknown>) => {
  const reports: unknown[] = [];

  for (let index = 0; index < times; index += 1) reports.push(await launchOnce());

  return reports;
};

const forget = ({ id, keychain }: Identity) => {
  Bun.spawnSync(['defaults', 'delete', id], { stdout: 'ignore', stderr: 'ignore' });
  // oxlint-disable-next-line visor/comments -- defaults delete leaves an empty plist behind
  // defaults leaves the domain's file behind, empty.
  rmSync(join(homedir(), 'Library/Preferences', `${id}.plist`), { force: true });

  // oxlint-disable-next-line visor/comments -- macOS asks before another build reads an item, never before one is made or deleted
  // The browser's key goes too: macOS would ask before letting the next build read it.
  for (const service of [keychain, `${keychain} Safe Storage`]) {
    Bun.spawnSync(['security', 'delete-generic-password', '-s', service], {
      stdout: 'ignore',
      stderr: 'ignore',
    });
  }

  for (const kept of ['Caches', 'HTTPStorages', 'WebKit', 'Application Support']) {
    rmSync(join(homedir(), 'Library', kept, id), { recursive: true, force: true });
  }

  // oxlint-disable-next-line visor/comments -- AppKit writes saved state here under -ApplePersistenceIgnoreState
  // Where -ApplePersistenceIgnoreState has AppKit write the window's state.
  rmSync(join(tmpdir(), `${id}.savedState`), { recursive: true, force: true });
};

const requireEverySuite = (launched: unknown) => {
  const suites =
    typeof launched === 'object' && launched !== null && 'suites' in launched
      ? launched.suites
      : undefined;

  const known = new Set<unknown>(SUITES);
  const missed = Array.isArray(suites) ? suites.filter((suite) => !known.has(suite)) : ['any'];

  if (missed.length) {
    throw new Error(`mac-bench.ts doesn't launch these suites: ${missed.join(', ')}.`);
  }
};

// Leaves the app on a page, then opens it there again, with nothing of it kept for the launches after.
const relaunch = async (kind: Relaunched, context: Launch, identity: Identity) => {
  const { leave, open } = RELAUNCHES[kind](context.run);

  await launch('leave', context, leave);

  const reports = await repeated(ITERATIONS, () => launch('relaunch', context, open));

  forget(identity);

  return reports;
};

const measure = async (context: Launch, identity: Identity) => {
  const wanted = new Set(context.run.scenarios);
  const start = (scenario: string) => () => launch(scenario, context);
  const measured: Record<string, unknown> = {};

  if (wanted.has('launch')) measured.launches = await repeated(ITERATIONS, start('launch'));

  if (wanted.has('fresh')) {
    measured.fresh = await repeated(ITERATIONS, () => {
      forget(identity);

      return launch('launch', context);
    });
  }

  if (wanted.has('idle')) {
    measured.idle = await launch('idle', context, [
      '-VisorBenchStreamKey',
      context.run.busy.stream,
    ]);
  }

  if (wanted.has('browse')) measured.browse = await repeated(ITERATIONS, start('browse'));

  if (wanted.has('visits')) measured.visits = await repeated(VISIT_LAUNCHES, start('visits'));

  if (wanted.has('navigation')) {
    measured.navigation = await repeated(VISIT_LAUNCHES, start('navigation'));
  }

  if (wanted.has('busy-navigation')) {
    measured.busyNavigation = await repeated(VISIT_LAUNCHES, start('busy-navigation'));
  }

  if (wanted.has('busy-launch')) {
    measured.busyLaunches = await repeated(ITERATIONS, start('busy-launch'));
  }

  if (wanted.has('relaunch')) {
    measured.relaunches = await relaunch('chat', context, identity);
    measured.paneRelaunches = await relaunch('panes', context, identity);
  }

  if (wanted.has('soak')) measured.soak = await launch('soak', context);

  if (wanted.has('browser')) measured.browser = await launch('browser', context);

  if (wanted.has('browser-unblocked')) {
    measured.browserUnblocked = await launch('browser-unblocked', context);
  }

  if (wanted.has(NAMED_ONLY)) {
    measured.browserMedia = await launch(NAMED_ONLY, context, ['-VisorFakeMedia', 'YES']);
  }

  const suites: Record<string, unknown> = {};

  for (const suite of SUITES) {
    if (!wanted.has(suite)) continue;

    const skipped = suite === 'editor' ? editorCheckBlocked(context.helper) : undefined;

    suites[suite] = skipped ? { skipped } : await launch(suite, context);
  }

  return { ...measured, suites };
};

const test = async (run: Run) => {
  const identity = benchIdentity();
  const scratch = mkdtempSync(join(tmpdir(), 'visor-mac-bench-'));

  const helper = buildEditorCheckHelper(scratch);

  const context: Launch = {
    run,
    scratch,
    fresh: crypto.randomUUID(),
    window: windowSize(helper),
    bundle: identity.id,
    helper,
  };

  const cleanUp = () => {
    quitApps();
    forget(identity);
    rmSync(scratch, { recursive: true, force: true });
  };

  // oxlint-disable-next-line visor/comments -- open launches the app outside this process tree
  // The app isn't this process's child, so a signal that ends the bench has to quit it too.
  exitOnSignal(cleanUp);

  try {
    // oxlint-disable-next-line visor/comments -- macOS checks a new binary on its first launch
    // The first launch after a build pays for macOS checking the new binary, and leaves the window
    // at the size the others open at.
    requireEverySuite(await launch('launch', context));

    const measured = await measure(context, identity);

    writeFileSync(
      run.out,
      JSON.stringify({
        os: `macOS ${read(['sw_vers', '-productVersion'])}`,
        appBytes: bytesIn(RELEASE),
        ...measured,
      }),
    );
  } finally {
    cleanUp();
  }
};

const USAGE = `Usage: bun tooling/ios/mac-bench.ts build
       bun tooling/ios/mac-bench.ts test --server origin --chat title --heavy-chat title --out file
                                         --shaped name|title|... --busy-layout panes --busy-chat key
                                         --busy-stream key
                                         [--scenarios ${SCENARIOS.join(',')}]`;

const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    server: { type: 'string' },
    chat: { type: 'string' },
    'heavy-chat': { type: 'string' },
    out: { type: 'string' },
    scenarios: {
      type: 'string',
      default: SCENARIOS.filter((name) => !OWN_DEMOS.has(name) && name !== NAMED_ONLY).join(','),
    },
    shaped: { type: 'string' },
    'busy-layout': { type: 'string' },
    'busy-chat': { type: 'string' },
    'busy-stream': { type: 'string' },
  },
});

const [command] = positionals;

const isScenario = (name: string): name is Scenario =>
  SCENARIOS.some((scenario) => scenario === name);

const scenarios = values.scenarios.split(',');

if (command === 'build' && positionals.length === 1) {
  await linkGhostty();
  build();
  await installCefIntoApp(APP, { identity: '-', devices: false });
} else if (
  command === 'test' &&
  positionals.length === 1 &&
  values.server &&
  values.chat &&
  values['heavy-chat'] &&
  values.out &&
  values.shaped &&
  values['busy-layout'] &&
  values['busy-chat'] &&
  values['busy-stream'] &&
  scenarios.every(isScenario)
) {
  const page = servePage();

  await test({
    server: values.server,
    chat: values.chat,
    heavyChat: values['heavy-chat'],
    out: values.out,
    scenarios: scenarios.filter(isScenario),
    shaped: values.shaped,
    busy: {
      layout: values['busy-layout'],
      chat: values['busy-chat'],
      stream: values['busy-stream'],
    },
    page: page.url.href,
  });
  await page.stop(true);
} else {
  console.error(USAGE);
  process.exit(2);
}
