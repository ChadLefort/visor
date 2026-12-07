// oxlint-disable-next-line visor/comments
// `bun run ios:ui` builds the iPhone UI tests once and runs them in shards, each on a simulator of
// its own against demos of its own, so no test needs anything set up by hand and no shard sees
// another's changes. A shard's shown demo is linked to GLaDOS and has no Rex. A second, also
// linked, drives a Rex server of its own, whose shells start in a home of their own, and the Rex
// tests set its sessions up themselves. A third stands in for GLaDOS with its fixture Rex.
// PerformanceTests run from `bun run bench --only ios`, OnDevice on a phone and ScreenshotWalk only
// for its pictures, so they're left out, and a skipped test fails the run.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { linkGhostty } from './ios-ghostty';
import type { Shard } from './ios-ui-shards';
import { planShards } from './ios-ui-shards';
import {
  appWarnings,
  IOS,
  pinnedRuntime,
  simctl,
  SIMULATOR_DEVICE,
  SIMULATOR_RUNTIME_BUILD,
  xcodeEnv,
} from './xcode';

// oxlint-disable-next-line visor/comments
// Kept between runs, outside the checkout so the demo's dev server never sees it, so a run after a
// small change builds only what changed.
const DERIVED = join(tmpdir(), 'visor-ios-ui');
const PRODUCTS = join(DERIVED, 'Build/Products');
const RESULTS = `${ROOT}/test-results/ios-ui.xcresult`;
const PHOTO = `${ROOT}/apps/app/src/demo/assets/phone-chambers.jpg`;
const ELSEWHERE = ['PerformanceTests', 'OnDevice', 'ScreenshotWalk'];
const DEMO_IDLE_MS = 180_000;
// oxlint-disable-next-line visor/comments
// A shard's simulator holds about 6 GB and its three demos about 1.2 GB, so the owner's 18 GB Mac
// fits two beside everything else it runs.
const SHARDS = 2;
const env = xcodeEnv();

type Child = ReturnType<typeof Bun.spawn>;

const children: Child[] = [];

const own = <Spawned extends Child>(child: Spawned) => {
  children.push(child);

  return child;
};

const eachLine = async (stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) => {
  const decoder = new TextDecoder();
  let pending = '';

  for await (const chunk of stream) {
    const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');

    pending = lines.pop() ?? '';
    lines.forEach(onLine);
  }

  if (pending) onLine(pending);
};

const xcodebuild = async (
  args: string[],
  extra: Record<string, string>,
  show: RegExp,
  label: string,
) => {
  const child = own(
    Bun.spawn(['xcodebuild', ...args], {
      cwd: ROOT,
      env: { ...env, ...extra },
      stdout: 'pipe',
      stderr: 'pipe',
    }),
  );

  const log: string[] = [];

  const keep = (line: string) => {
    log.push(line);

    if (show.test(line)) console.log(`${label}${line}`);
  };

  await Promise.all([eachLine(child.stdout, keep), eachLine(child.stderr, keep)]);

  return { exitCode: await child.exited, log: log.join('\n') };
};

const xctestruns = () =>
  existsSync(PRODUCTS) ? [...new Bun.Glob('*.xctestrun').scanSync(PRODUCTS)] : [];

// oxlint-disable-next-line visor/comments
// The shards run the build through its .xctestrun, the file xcodebuild documents for running built
// tests, so none of them loads the project or its packages again. One left by an older Xcode would
// point at stale products.
const build = async () => {
  for (const name of xctestruns()) rmSync(join(PRODUCTS, name));

  const built = await xcodebuild(
    [
      'build-for-testing',
      '-project',
      `${IOS}/Visor.xcodeproj`,
      '-scheme',
      'Visor',
      '-onlyUsePackageVersionsFromResolvedFile',
      '-destination',
      'generic/platform=iOS Simulator',
      '-derivedDataPath',
      DERIVED,
      'ARCHS=arm64',
    ],
    {},
    /error:|\*\* .+ \*\*/,
    '',
  );

  if (built.exitCode !== 0) throw new Error('The UI tests didn’t build.');

  const warnings = appWarnings(built.log);

  if (warnings.length) {
    throw new Error([...warnings, 'The build has warnings, which count as errors.'].join('\n'));
  }

  const [xctestrun, ...more] = xctestruns();

  if (!xctestrun || more.length) {
    throw new Error(
      `The build left ${more.length + (xctestrun ? 1 : 0)} .xctestrun files, not one.`,
    );
  }

  return join(PRODUCTS, xctestrun);
};

// oxlint-disable-next-line visor/comments
// Its shells start in a home of their own, so an agent CLI a test starts there finds none of the
// owner's sign-ins.
const startRex = async (scratch: string) => {
  const home = join(scratch, 'rex-home');
  const socket = join(scratch, 'rex.sock');

  mkdirSync(home);
  // oxlint-disable-next-line visor/comments
  // zsh asks a new user to set it up when the home has no .zshrc.
  writeFileSync(join(home, '.zshrc'), '');
  own(
    Bun.spawn(
      [
        'rex',
        'server',
        'run',
        '--listen',
        `unix://${socket}`,
        '--state-dir',
        join(scratch, 'rex-state'),
        '--restore=false',
      ],
      {
        env: {
          PATH: process.env.PATH ?? '',
          SHELL: process.env.SHELL ?? '/bin/zsh',
          USER: process.env.USER ?? '',
          TMPDIR: tmpdir(),
          HOME: home,
          LANG: 'en_US.UTF-8',
        },
        stdout: 'ignore',
        stderr: 'ignore',
      },
    ),
  );

  for (let waited = 0; !existsSync(socket); waited += 100) {
    if (waited > 15_000) throw new Error('The UI tests’ Rex server didn’t start.');

    await Bun.sleep(100);
  }

  return `unix://${socket}`;
};

const startDemo = async (name: string, args: string[], extra: Record<string, string> = {}) => {
  const { REX_SERVER: _owners, ...rest } = process.env;

  const child = own(
    Bun.spawn([process.execPath, 'src/dev-demo.ts', '--no-open', '--port', '0', ...args], {
      cwd: `${ROOT}/apps/app`,
      env: { ...rest, ...extra },
      stdout: 'pipe',
      stderr: 'pipe',
    }),
  );

  const log: string[] = [];
  const idle = Promise.withResolvers<string>();
  let origin: string | undefined;

  const watch = (line: string) => {
    log.push(line);
    origin ??= /^Visor demo: (http:\S+)$/.exec(line)?.[1];

    if (line === 'Visor demo is idle.' && origin) idle.resolve(origin);
  };

  void eachLine(child.stdout, watch);
  void eachLine(child.stderr, watch);

  const tail = () => log.slice(-30).join('\n');

  void child.exited.then((code) =>
    idle.reject(new Error(`The ${name} demo stopped with ${code}:\n${tail()}`)),
  );

  const timer = setTimeout(
    () => idle.reject(new Error(`The ${name} demo wasn’t idle after 3 minutes:\n${tail()}`)),
    DEMO_IDLE_MS,
  );

  try {
    return await idle.promise;
  } finally {
    clearTimeout(timer);
  }
};

const pinned = () => {
  const runtime = pinnedRuntime();

  if (!runtime) {
    throw new Error(
      `The UI tests run on iOS 27.2 (${SIMULATOR_RUNTIME_BUILD}), which this Mac doesn't have. Add it in Xcode's Components settings.`,
    );
  }

  return runtime.identifier;
};

const bootSimulators = (devices: readonly string[]) => {
  for (const device of devices) simctl(['boot', device]);

  for (const device of devices) {
    // oxlint-disable-next-line visor/comments
    // A new simulator keeps setting itself up after `boot` returns, which would slow the first launches.
    simctl(['bootstatus', device, '-b']);
    simctl(['addmedia', device, PHOTO]);
  }
};

type TestNode = { nodeType: string; name: string; result?: string; children?: TestNode[] };

const TestNodeSchema: z.ZodMiniType<TestNode> = z.object({
  nodeType: z.string(),
  name: z.string(),
  result: z.optional(z.string()),
  children: z.optional(z.array(z.lazy(() => TestNodeSchema))),
});

const TestsSchema = z.object({ testNodes: z.array(TestNodeSchema) });

const outcomes = (bundle: string) => {
  const read = Bun.spawnSync(
    ['xcrun', 'xcresulttool', 'get', 'test-results', 'tests', '--path', bundle, '--compact'],
    { env, stdout: 'pipe', stderr: 'pipe' },
  );

  if (read.exitCode !== 0) return [];

  const found: { name: string; result: string; why: string }[] = [];

  const walk = (node: TestNode, suite: string) => {
    if (node.nodeType === 'Test Case') {
      const why = (node.children ?? [])
        .filter((child) => child.nodeType.endsWith('Message'))
        .map((child) => child.name)
        .join(' ');

      found.push({ name: `${suite}/${node.name}`, result: node.result ?? 'Unknown', why });
    }

    for (const child of node.children ?? []) {
      walk(child, node.nodeType === 'Test Suite' ? node.name : suite);
    }
  };

  for (const node of TestsSchema.parse(JSON.parse(read.stdout.toString())).testNodes) {
    walk(node, '');
  }

  return found;
};

const startShardDemos = async (directory: string, shard: string) => {
  const quiet = ['--no-chrome', '--no-jira'];

  mkdirSync(directory);

  const [server, rexServer, glados] = await Promise.all([
    startDemo(`${shard} shown`, ['--linked']),
    startRex(directory).then((rex) =>
      startDemo(`${shard} Rex`, ['--linked', ...quiet], { DEMO_REX_SERVER: rex }),
    ),
    startDemo(`${shard} GLaDOS`, [...quiet, '--rex-fixture']),
  ]);

  return {
    TEST_RUNNER_VISOR_SERVER: server,
    TEST_RUNNER_VISOR_REX_SERVER: rexServer,
    TEST_RUNNER_VISOR_LINKED_SERVER: glados,
  };
};

type ShardRun = {
  shard: Shard;
  xctestrun: string;
  device: string;
  servers: Record<string, string>;
  bundle: string;
  label: string;
};

const test = async ({ shard, xctestrun, device, servers, bundle, label }: ShardRun) => {
  const tested = await xcodebuild(
    [
      'test-without-building',
      '-xctestrun',
      xctestrun,
      '-destination',
      `id=${device}`,
      '-resultBundlePath',
      bundle,
      '-parallel-testing-enabled',
      'NO',
      ...[...ELSEWHERE, ...shard.skip].map((name) => `-skip-testing:VisorUITests/${name}`),
      ...shard.only.map((name) => `-only-testing:VisorUITests/${name}`),
    ],
    servers,
    /^Test Case .+ (passed|failed|skipped)|: error: /,
    label,
  );

  return { label, bundle, exitCode: tested.exitCode, all: outcomes(bundle) };
};

type Tested = Awaited<ReturnType<typeof test>>;

const report = (runs: readonly Tested[]) => {
  const all = runs.flatMap((run) => run.all);
  const bad = all.filter(({ result }) => result !== 'Passed');

  const broken = runs.filter(
    ({ all: ran, exitCode }) =>
      !ran.length || (exitCode !== 0 && ran.every(({ result }) => result === 'Passed')),
  );

  console.log(
    [
      '',
      ...bad.map(({ name, result, why }) => `${result}: ${name} ${why}`),
      ...broken.map(({ label, all: ran, exitCode }) =>
        ran.length ? `${label}xcodebuild stopped with ${exitCode}.` : `${label}ran no tests.`,
      ),
      `${all.length - bad.length} of ${all.length} passed.`,
    ].join('\n'),
  );

  return broken.length === 0 && bad.length === 0 ? 0 : 1;
};

const keepResults = (bundles: readonly string[]) => {
  const [first, ...others] = bundles.filter((bundle) => existsSync(bundle));

  if (!first) return;

  if (others.length) {
    const merged = Bun.spawnSync(
      ['xcrun', 'xcresulttool', 'merge', '--output-path', RESULTS, first, ...others],
      { env, stdout: 'pipe', stderr: 'pipe' },
    );

    if (merged.exitCode !== 0) {
      throw new Error(`The shards’ results didn’t merge: ${merged.stderr.toString().trim()}`);
    }
  } else {
    cpSync(first, RESULTS, { recursive: true });
  }

  console.log(`The results are in ${RESULTS}.`);
};

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { only: { type: 'string', multiple: true, default: [] } },
});

const shards = planShards(values.only, SHARDS);
const scratch = mkdtempSync(join(tmpdir(), 'visor-ios-ui-'));
const devices: string[] = [];
let cleaning: Promise<void> | undefined;

const cleanUp = () => {
  cleaning ??= (async () => {
    for (const child of children) child.kill('SIGTERM');

    try {
      if (devices.length) simctl(['delete', ...devices]);
    } finally {
      await Promise.all(children.map((child) => child.exited));
      rmSync(scratch, { recursive: true, force: true });
    }
  })();

  return cleaning;
};

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    void cleanUp().finally(() => process.exit(130));
  });
}

try {
  await linkGhostty();
  rmSync(RESULTS, { recursive: true, force: true });

  const [xctestrun, started] = await Promise.all([
    build(),
    Promise.all(
      shards.map(async (shard, index) => {
        const directory = join(scratch, `${index + 1}`);

        return {
          shard,
          bundle: `${directory}.xcresult`,
          label: shards.length > 1 ? `[${index + 1}] ` : '',
          servers: await startShardDemos(directory, `shard ${index + 1}`),
        };
      }),
    ),
  ]);

  const runtime = pinned();

  const placed = started.map((run, index) => {
    const device = simctl([
      'create',
      `Visor UI tests ${process.pid} ${index + 1}`,
      SIMULATOR_DEVICE,
      runtime,
    ]);

    devices.push(device);

    return { ...run, xctestrun, device };
  });

  bootSimulators(devices);

  const runs = await Promise.all(placed.map(test));

  process.exitCode = report(runs);
  keepResults(runs.map(({ bundle }) => bundle));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await cleanUp();
}
