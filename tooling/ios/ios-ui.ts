import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { AGENT_CLIS } from '@visor/shared/terminal/terminals';
import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { linkGhostty } from './ios-ghostty';
import type { Shard } from './ios-ui-shards';
import { planShards } from './ios-ui-shards';
import {
  appWarnings,
  bootFully,
  IOS,
  keptDerivedData,
  pinnedRuntime,
  simctl,
  SIMULATOR_DEVICE,
  SIMULATOR_RUNTIME_BUILD,
  xcodeEnv,
} from './xcode';

const DERIVED = keptDerivedData('visor-ios-ui');
const PRODUCTS = join(DERIVED, 'Build/Products');
const RESULTS = `${ROOT}/test-results/ios-ui.xcresult`;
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

// oxlint-disable-next-line visor/comments -- why Rex's shells get a home of their own
// Its shells start in a home of their own, whose stand-ins answer for every agent CLI Visor offers,
// so a test that starts an agent in a Rex window never starts the real one this Mac has.
const startRex = async (scratch: string) => {
  const home = join(scratch, 'rex-home');
  const bin = join(home, '.local/bin');
  const socket = join(scratch, 'rex.sock');

  mkdirSync(bin, { recursive: true });

  for (const { name, command } of AGENT_CLIS) {
    writeFileSync(join(bin, command), `#!/bin/sh\necho 'The UI tests stand in for ${name}.'\n`, {
      mode: 0o755,
    });
  }

  // oxlint-disable-next-line visor/comments -- zsh startup order
  // zsh reads .zshrc in every interactive shell, login or not, after /etc/zprofile's path_helper
  // has put the system's directories first, so the stand-ins go in front there.
  writeFileSync(join(home, '.zshrc'), `path=(${JSON.stringify(bin)} $path)\n`);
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
          SHELL: '/bin/zsh',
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

// oxlint-disable-next-line visor/comments -- WebKit loads Vite's unbundled modules one by one
// The demos serve a production build: Vite's dev server sends the code page as about 1,400 modules,
// which a busy simulator's WebKit took over a minute to load.
const buildWeb = async (outDir: string) => {
  const child = own(
    Bun.spawn(
      [
        process.execPath,
        '--bun',
        'vite',
        'build',
        '--configLoader',
        'native',
        '--outDir',
        outDir,
        '--logLevel',
        'warn',
      ],
      { cwd: `${ROOT}/apps/app`, stdout: 'ignore', stderr: 'pipe' },
    ),
  );

  const [code, output] = await Promise.all([child.exited, new Response(child.stderr).text()]);

  if (code !== 0) throw new Error(`The web build failed:\n${output.slice(-4000)}`);
};

const startDemo = async (
  name: string,
  web: string,
  args: string[],
  extra: Record<string, string> = {},
) => {
  const { REX_SERVER: _owners, NODE_ENV: _mode, ...rest } = process.env;

  const child = own(
    Bun.spawn(
      [
        process.execPath,
        '--preload',
        './src/build/bench/production-preload.ts',
        'src/dev-demo.ts',
        '--no-open',
        '--port',
        '0',
        ...args,
      ],
      {
        cwd: `${ROOT}/apps/app`,
        env: { ...rest, ...extra, DEMO_PRODUCTION_BUILD: web },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    ),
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

  for (const device of devices) bootFully(device);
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

const startShardDemos = async (directory: string, web: string, shard: string) => {
  const quiet = ['--no-chrome', '--no-jira'];

  mkdirSync(directory);

  const [server, rexServer, glados] = await Promise.all([
    startDemo(`${shard} shown`, web, ['--linked', '--heavy-chat', '--shaped-chats']),
    startRex(directory).then((rex) =>
      startDemo(`${shard} Rex`, web, ['--linked', ...quiet], { DEMO_REX_SERVER: rex }),
    ),
    startDemo(`${shard} GLaDOS`, web, [...quiet, '--rex-fixture']),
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

  // oxlint-disable-next-line visor/comments -- the server bundle resolves packages from where it sits
  // Inside the app, so the server bundle finds the app's node_modules.
  const web = `${ROOT}/apps/app/test-results/ios-ui-web`;

  const [xctestrun, started] = await Promise.all([
    build(),
    buildWeb(web).then(() =>
      Promise.all(
        shards.map(async (shard, index) => {
          const directory = join(scratch, `${index + 1}`);

          return {
            shard,
            bundle: `${directory}.xcresult`,
            label: shards.length > 1 ? `[${index + 1}] ` : '',
            servers: await startShardDemos(directory, web, `shard ${index + 1}`),
          };
        }),
      ),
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
