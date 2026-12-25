import { mkdir, readdir } from 'node:fs/promises';
import { arch, cpus, loadavg, platform, release, totalmem } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { objectKeys } from '@visor/shared/object-keys';

import { readRealChat, realChatDirectory } from '~/demo/real-chat/export-format';

import { measureBackend } from './backend';
import { combineRuns, formatSpreads } from './baseline';
import { closeBrowser, measureGrowth, measureLoads, measureStreaming } from './browser';
import { buildApp, measureBundle, root } from './build';
import { compareResults, comparisonWarnings, formatComparison } from './compare';
import type { Change } from './compare';
import { MachineUnfit, unfit, watchMachine } from './conditions/conditions';
import type { MachineWatch } from './conditions/conditions';
import { startDemo } from './demo';
import { measureEndpoints } from './endpoints';
import { measureFrame } from './frame';
import { appLane, DEFAULT_HISTORY, formatHistory, MAC_APP_PLATFORM, recordResult } from './history';
import type { AppLane, RunStatus } from './history';
import { measureInteractions } from './interactions';
import { buildIos, measureIos } from './ios';
import { measureLighthouse } from './lighthouse';
import { formatInteractionsBeside, measureWebBeside } from './mac/beside';
import { editorSkipped, macMetrics } from './mac/metrics';
import { buildMac, runMac } from './mac/run';
import { formatTargets } from './mac/targets';
import { formatMacVersusWeb } from './mac/web';
import {
  assertMeasurementContract,
  CONTRACT_VERSION,
  formatValue,
  GROUPS,
  inGroup,
  measured,
  ResultSchema,
  table,
} from './metrics';
import type { Group, Metric, Result } from './metrics';
import { runMicroBenchmarks } from './micro';
import { withSignalCleanup } from './process';
import { measureOnHost } from './remote';
import { measureIdle, measureRender, measureServer, seeded, settle } from './server';
import { measureShift } from './shift';
import { readSource } from './source';
import { measureTurn } from './turn';
import { measureVisor } from './visor';

const GROUP_NAMES = objectKeys(GROUPS);

// oxlint-disable-next-line visor/comments -- Xcode, the simulator and Lighthouse make these groups slow
// The iPhone's group needs Xcode and a simulator and takes about 20 minutes, the Mac's needs Xcode
// and the screen for about 7, and Lighthouse's takes about 8, so each runs only when asked, on its
// own, against a baseline of its own.
const SOLO_GROUPS: readonly Group[] = ['ios', 'mac', 'lighthouse'];

const DEFAULT_GROUPS = GROUP_NAMES.filter((group) => !SOLO_GROUPS.includes(group));

const USAGE = `Usage:
  bun run bench [--only ${DEFAULT_GROUPS.join(',')}] [--compare [ref|file]] [--no-fail]
                [--record] [--history file] [--baseline file]
  bun run bench --only ios [--device udid] [--host ssh-host] [--compare [ref|file]] [--no-fail]
                [--record]
  bun run bench --only mac [--compare [ref|file]] [--no-fail] [--record]
  bun run bench --only lighthouse [--compare [ref|file]] [--no-fail] [--record]
  bun run bench:micro
  bun run bench:baseline [--only ios [--device udid] | --only mac | --only lighthouse] [--runs N]
                         [--baseline file]
  bun run bench:report [--only ios | --only mac] [--last N] [--history file]`;

const RESULTS = join(root, 'perf/results');
export const BASELINE = join(root, 'perf/baseline.json');
const IOS_BASELINE = join(root, 'perf/baseline-ios.json');
const IOS_DEVICE_BASELINE = join(root, 'perf/baseline-ios-device.json');
export const MAC_BASELINE = join(root, 'perf/baseline-mac.json');
const LIGHTHOUSE_BASELINE = join(root, 'perf/baseline-lighthouse.json');

const fail = (message: string): never => {
  throw new Error(`${message}\n\n${USAGE}`);
};

const isGroup = (value: string): value is Group => GROUP_NAMES.some((group) => group === value);

const parseGroups = (value: string) =>
  value.split(',').map((group) => (isGroup(group) ? group : fail(`Unknown group ${group}.`)));

const parseCount = (flag: string, value: string) => {
  const count = Number.parseInt(value, 10);

  return count > 0 ? count : fail(`${flag} needs a positive number.`);
};

const readFlags = (args: string[]) => {
  const flags: {
    only?: Group[];
    compare?: string;
    record: boolean;
    history: string;
    baseline?: string;
    device?: string;
    host?: string;
    last: number;
    runs: number;
  } = {
    record: false,
    history: DEFAULT_HISTORY,
    last: 10,
    runs: 3,
  };

  const value = (index: number) =>
    args[index + 1]?.startsWith('--') ? undefined : args[index + 1];

  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    const given = value(index);

    if (flag === '--no-fail') {
      continue;
    } else if (flag === '--record') {
      flags.record = true;
    } else if (flag === '--compare') {
      flags.compare = given ?? '';
    } else if (given === undefined) {
      fail(`Unknown option ${flag}, or it needs a value.`);
    } else if (flag === '--only') {
      flags.only = parseGroups(given);
    } else if (flag === '--baseline') {
      flags.baseline = resolve(given);
    } else if (flag === '--history') {
      flags.history = resolve(given);
    } else if (flag === '--last') {
      flags.last = parseCount(flag, given);
    } else if (flag === '--runs') {
      flags.runs = parseCount(flag, given);
    } else if (flag === '--device') {
      flags.device = given;
    } else if (flag === '--host') {
      flags.host = given;
    } else {
      fail(`Unknown option ${flag}.`);
    }

    if (given !== undefined && flag !== '--record') {
      index += 1;
    }
  }

  return flags;
};

const parseFlags = (args: string[]) => {
  const flags = readFlags(args);
  const solo = SOLO_GROUPS.find((group) => flags.only?.includes(group));

  if (solo && flags.only?.length !== 1) {
    fail(`The ${solo} group runs on its own.`);
  }

  const ios = solo === 'ios';
  const lighthouse = solo === 'lighthouse';
  const app: AppLane | undefined = solo === 'ios' || solo === 'mac' ? solo : undefined;

  if (flags.device !== undefined && !ios) {
    fail('--device needs --only ios.');
  }

  if (flags.host !== undefined && !ios) {
    fail('--host needs --only ios.');
  }

  const iosBaseline = flags.device === undefined ? IOS_BASELINE : IOS_DEVICE_BASELINE;
  const appBaseline = { ios: iosBaseline, mac: MAC_BASELINE };
  const soloBaseline = lighthouse ? LIGHTHOUSE_BASELINE : BASELINE;
  const baseline = flags.baseline ?? (app ? appBaseline[app] : soloBaseline);

  return {
    ...flags,
    app,
    lighthouse,
    baseline,
    compare: flags.compare === '' ? baseline : flags.compare,
  };
};

const parseLocalFlags = (args: string[]) => {
  const flags = parseFlags(args);

  return flags.host === undefined ? flags : fail('--host runs only with bun run bench.');
};

const appOf = (result: Result) => appLane(result.machine.platform);

const git = (args: string[]) => {
  const { stdout, exitCode } = Bun.spawnSync(['git', ...args], { cwd: root, stderr: 'ignore' });

  return exitCode === 0 ? stdout.toString().trim() : undefined;
};

const readResult = async (path: string) => ResultSchema.parse(await Bun.file(path).json());

const resultFiles = async (sha?: string) =>
  (await readdir(RESULTS).catch(() => []))
    .filter((file) => file.endsWith('.json') && (!sha || file.startsWith(sha.slice(0, 12))))
    .toSorted((a, b) => a.slice(13).localeCompare(b.slice(13)))
    .map((file) => join(RESULTS, file));

const isLighthouse = (result: Result) =>
  result.metrics.every((metric) => inGroup(metric, 'lighthouse'));

const covers = (result: Result, only: readonly Group[] = []) =>
  only.every((group) => result.metrics.some((metric) => inGroup(metric, group)));

const comparisonTarget = async (
  target: string,
  {
    app,
    lighthouse,
    only,
  }: { app: AppLane | undefined; lighthouse: boolean; only?: readonly Group[] },
) => {
  if (await Bun.file(target).exists()) {
    return { label: basename(target, '.json'), result: await readResult(target) };
  }

  const sha = git(['rev-parse', '--verify', '--quiet', `${target}^{commit}`]);

  if (!sha) {
    throw new Error(`${target} is neither a result file nor a Git ref.`);
  }

  const result = (await Promise.all((await resultFiles(sha)).map(readResult))).findLast(
    (candidate) =>
      appOf(candidate) === app && isLighthouse(candidate) === lighthouse && covers(candidate, only),
  );

  if (!result) {
    throw new Error(
      `perf/results has no run of ${target}${only ? ` with ${only.join(',')}` : ''}. Run bun run bench${only ? ` --only ${only.join(',')}` : ''} there first.`,
    );
  }

  return { label: target, result };
};

type Step = <T>(name: string, run: () => Promise<T>) => Promise<T>;

const iosPlatform = (device: string | undefined) =>
  device === undefined ? 'iphonesimulator' : 'iphoneos';

const appPlatform = (app: AppLane, device: string | undefined) =>
  app === 'mac' ? MAC_APP_PLATFORM : iosPlatform(device);

const measureIosGroup = async (
  result: Result,
  step: Step,
  demoLog: string[],
  device: string | undefined,
) => {
  const realChat = process.env.VISOR_BENCH_REAL
    ? realChatDirectory(process.env.VISOR_BENCH_REAL)
    : undefined;

  const real = realChat && (await readRealChat(realChat)).name;

  // A phone reaches the demo over the LAN, so for one it's sealed.
  const demo = await step('demo start', () =>
    startDemo(demoLog, {
      chats: ['--long-chat', '--heavy-chat', '--shaped-chats'],
      realChat,
      sealed: device !== undefined,
    }),
  );

  try {
    await step('demo settling', () => settle(demo.origin));

    const { destination, metrics } = await step('ios', () => measureIos(demo.origin, device, real));

    result.metrics.push(...metrics);
    result.machine = { ...result.machine, os: `${destination.os} on ${destination.name}` };
  } finally {
    await demo.stop();
  }
};

// The newest run here that cold-loaded the web pages, or the web baseline, to set the Mac's screens beside.
const webLoads = async () => {
  const runs = await Promise.all((await resultFiles()).map(readResult));

  const loaded = runs.findLast(
    (run) => !appOf(run) && run.metrics.some((metric) => inGroup(metric, 'loads')),
  );

  return loaded ?? (await readResult(BASELINE));
};

const macDemos =
  (step: Step, demoLog: string[]) =>
  async <T>(
    name: string,
    flags: ('--long-lists' | '--code-files')[],
    measure: (origin: string) => Promise<T>,
  ) => {
    const demo = await step(`${name} demo start`, () =>
      startDemo(demoLog, { chats: ['--long-chat', '--heavy-chat', '--shaped-chats', ...flags] }),
    );

    try {
      await step(`${name} demo settling`, () => settle(demo.origin));

      return await step(name, () => measure(demo.origin));
    } finally {
      await demo.stop();
    }
  };

const measureMacGroup = async (
  result: Result,
  step: Step,
  demoLog: string[],
  watch: MachineWatch,
  progress: (message: string) => void,
) => {
  const withDemo = macDemos(step, demoLog);

  const measured = (
    name: string,
    flags: ('--long-lists' | '--code-files')[],
    scenarios?: string[],
  ) => withDemo(name, flags, (origin) => runMac(origin, scenarios));

  const main = await measured('mac', []);

  await step('load settling', watch.nextPart);

  const attempt = async <T>(what: string, measure: () => Promise<T>) => {
    try {
      return await measure();
    } catch (error) {
      progress(`\n${what} failed: ${error instanceof Error ? error.message : String(error)}\n`);

      return undefined;
    }
  };

  const web = await attempt('The web beside the Mac', () =>
    withDemo('mac beside the web', [], measureWebBeside),
  );

  await step('load settling', watch.nextPart);

  // The list steps run against a demo of their own, so their rows don't change what the others see.
  const { destination, metrics, failed } = macMetrics(
    main,
    await measured('mac lists', ['--long-lists'], ['lists', 'sidebars', 'servers', 'diffs']),
  );

  if (failed.length) {
    progress(`\nThese Mac steps failed and have no reading:\n${failed.join('\n')}\n`);
  }

  result.metrics.push(...metrics, ...(web ?? []));
  result.machine = { ...result.machine, os: `${destination.os} in ${destination.name}` };

  // The editor check passes or fails rather than measures, against the web client --code-files
  // adds, so a failure is reported without losing what the Mac measured.
  const skipped = await attempt('The Mac editor check', async () =>
    editorSkipped(await measured('mac editor', ['--code-files'], ['editor'])),
  );

  if (skipped) progress(`\nThe Mac editor check was skipped: ${skipped}\n`);

  progress(
    `\nThe Mac beside the web:\n${formatMacVersusWeb(metrics, (await webLoads()).metrics)}\n\n${formatInteractionsBeside(result.metrics)}\n`,
  );
};

type Demo = Awaited<ReturnType<typeof startDemo>>;

type Wants = (...names: Group[]) => boolean;

type Reports = { path: string; progress: (message: string) => void };

const measureSeededDemo = async (demo: Demo, metrics: Metric[], wants: Wants, step: Step) => {
  if (wants('server')) {
    metrics.push(
      measured('rss', 'server: demo rss after seeding', await demo.rss()),
      ...(await step('server', () => measureServer(demo.origin))),
      ...(await step('render', () => measureRender(demo.origin))),
    );
  }

  if (wants('loads')) {
    metrics.push(
      ...(await step('cold loads', () => measureLoads(demo.origin))),
      ...(await step('growth', () => measureGrowth(demo.origin))),
    );
  }
};

const measureSettledDemo = async (
  demo: Demo,
  metrics: Metric[],
  wants: Wants,
  step: Step,
  reports: Reports,
) => {
  if (wants('lighthouse')) {
    metrics.push(
      ...(await step('lighthouse', () =>
        measureLighthouse(demo.origin, reports.path, reports.progress),
      )),
    );
  }

  if (wants('shift')) {
    metrics.push(...(await step('shift', () => measureShift(demo.origin))));
  }

  if (wants('stream')) {
    metrics.push(
      ...(await step('streaming', () => measureStreaming(demo.origin))),
      measured('rss', 'stream: demo rss after streaming', await demo.rss()),
    );
  }

  if (wants('idle')) {
    metrics.push(...(await step('idle', () => measureIdle(demo.origin))));
  }

  if (wants('interactions')) {
    metrics.push(...(await step('interactions', () => measureInteractions(demo.origin))));
  }
};

const measureDemoGroups = async (
  metrics: Metric[],
  wants: Wants,
  step: Step,
  demoLog: string[],
  reports: Reports,
) => {
  const demo = wants('server', 'loads', 'shift', 'stream', 'idle', 'interactions', 'lighthouse')
    ? await step('demo start', () => startDemo(demoLog))
    : undefined;

  try {
    if (demo) {
      await step('demo seeding', () => seeded(demo.origin));
      await measureSeededDemo(demo, metrics, wants, step);
    }

    // A chat that finishes mid-stream would add its own updates to the streaming numbers, and a
    // reply still arriving would move its conversation while the shift group watches it.
    if (demo && wants('shift', 'stream', 'idle', 'interactions', 'lighthouse')) {
      await step('demo settling', () => settle(demo.origin));
      await measureSettledDemo(demo, metrics, wants, step, reports);
    }
  } finally {
    await closeBrowser();
    await demo?.stop();
  }
};

const BUILT_GROUPS: readonly Group[] = [
  'bundle',
  'visor',
  'backend',
  'server',
  'loads',
  'shift',
  'stream',
  'idle',
  'interactions',
  'ios',
  'mac',
  'lighthouse',
];

const timedStep =
  (progress: (message: string) => void): Step =>
  async (name, run) => {
    const started = performance.now();
    const value = await run();

    progress(`bench: ${name} ${((performance.now() - started) / 1000).toFixed(1)}s`);

    return value;
  };

const measureUnbuilt = async (metrics: Metric[], wants: Wants, step: Step) => {
  if (wants('micro')) {
    metrics.push(...(await step('micro', runMicroBenchmarks)).metrics);
  }

  if (wants('endpoints')) {
    metrics.push(...(await step('endpoints', measureEndpoints)));
  }

  if (wants('turn')) {
    metrics.push(...(await step('turn', measureTurn)));
  }

  if (wants('frame')) {
    metrics.push(...(await step('frame', measureFrame)));
  }
};

const measure = async (
  groups: readonly Group[],
  result: Result,
  progress: (message: string) => void,
  demoLog: string[],
  watch: MachineWatch,
  device: string | undefined,
) => {
  const { metrics } = result;
  const step = timedStep(progress);
  const asked = new Set(groups);
  const wants = (...names: Group[]) => names.some((name) => asked.has(name));

  await watch.ready('start');

  await measureUnbuilt(metrics, wants, step);

  if (!wants(...BUILT_GROUPS)) {
    return;
  }

  await step('build', buildApp);

  if (wants('ios')) {
    await step('ios build', () => buildIos(device));
  }

  if (wants('mac')) {
    await step('mac build', buildMac);
  }

  await step('load settling', () => watch.ready('built'));

  if (wants('ios')) {
    return measureIosGroup(result, step, demoLog, device);
  }

  if (wants('mac')) {
    return measureMacGroup(result, step, demoLog, watch, progress);
  }

  if (wants('bundle')) {
    metrics.push(...(await step('bundle', measureBundle)));
  }

  if (wants('visor')) {
    metrics.push(...(await step('visor', measureVisor)));
  }

  if (wants('backend')) {
    metrics.push(...(await step('backend', measureBackend)));
  }

  await measureDemoGroups(metrics, wants, step, demoLog, {
    path: join(RESULTS, 'lighthouse', runName(result)),
    progress,
  });

  return;
};

const runName = ({ sha, date }: Result) => `${sha.slice(0, 12)}-${date.replaceAll(/[:.]/g, '-')}`;

const describeRun = (
  metrics: Metric[],
  durationMs: number,
  load: number,
  source: Awaited<ReturnType<typeof readSource>>,
): Result => {
  return {
    contractVersion: CONTRACT_VERSION,
    ...source,
    date: new Date().toISOString(),
    machine: {
      host: 'local',
      platform: platform(),
      arch: arch(),
      cpu: cpus()[0]?.model ?? 'unknown',
      cores: cpus().length,
      memoryGB: Math.round(totalmem() / 1024 ** 3),
      os: `${platform()} ${release()} ${arch()}`,
      bun: Bun.version,
      load: Math.round(load * 10) / 10,
    },
    durationMs,
    runs: 1,
    metrics,
  };
};

export type Outcome = {
  result: Result;
  status: RunStatus;
  changes: Change[];
  warnings: string[];
  demoLog: string[];
  reason?: string;
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const conditionWarnings = ({ dirty, machine }: Result) => [
  ...(dirty ? ['Source had uncommitted changes during the run.'] : []),
  ...(machine.load > machine.cores
    ? [
        `Machine was busy: load ${machine.load.toFixed(1)} on ${machine.cores} cores; timings may be noisy.`,
      ]
    : []),
  ...(machine.state?.lowPower ? ['Low power mode was on during the run.'] : []),
  ...(machine.state && machine.state.thermalPressure > 0
    ? ['The machine throttled for heat during the run.']
    : []),
];

const report = (
  { result, changes, warnings, reason }: Outcome,
  label: string | undefined,
  log: (message: string) => void,
  progress: (message: string) => void,
) => {
  for (const warning of warnings) {
    log(`Warning: ${warning}`);
  }

  if (reason) {
    progress(`bench: ${reason}`);
  }

  log(
    table([
      ['metric', 'value', 'budget'],
      ...result.metrics.map(({ name, value, unit, budget }) => [
        name,
        formatValue(value, unit),
        budget === undefined ? '' : `${formatValue(budget, unit)}${value > budget ? ' OVER' : ''}`,
      ]),
    ]),
  );
  log(`Measured in ${(result.durationMs / 1000).toFixed(0)}s`);

  const targets = formatTargets(result.metrics);

  if (targets) log(`\n${targets}`);

  if (label === undefined) {
    return;
  }

  const regressions = changes.filter((change) => change.regressed);

  log(`\n${formatComparison(changes, label)}`);

  if (regressions.length) {
    log(
      `\n${regressions.length} regression${regressions.length === 1 ? '' : 's'} past tolerance: ${regressions.map(({ name }) => name).join(', ')}`,
    );
  } else if (!reason) {
    log('\nNo regressions past tolerance.');
  }
};

type Flags = ReturnType<typeof parseFlags>;

const measureTimed = async (
  flags: Flags,
  { result, demoLog, warnings }: Outcome,
  source: Awaited<ReturnType<typeof readSource>>,
  progress: (message: string) => void,
) => {
  const started = performance.now();

  if (flags.app) result.machine.platform = appPlatform(flags.app, flags.device);

  const watch = watchMachine(flags.app !== undefined, progress);

  try {
    await measure(flags.only ?? DEFAULT_GROUPS, result, progress, demoLog, watch, flags.device);
  } finally {
    result.durationMs = Math.round(performance.now() - started);
    result.machine = { ...result.machine, ...watch.stop() };

    const after = await readSource(root);
    const changed = after.sourceFingerprint !== source.sourceFingerprint;

    result.dirty ||= after.dirty || changed;

    if (changed) {
      warnings.push('Tracked source changed during the run; measurements were retained.');
    }
  }
};

const measureRemotely = async (
  host: string,
  device: string | undefined,
  { result, warnings }: Outcome,
  source: Awaited<ReturnType<typeof readSource>>,
  progress: (message: string) => void,
) => {
  result.machine = { ...result.machine, host, platform: iosPlatform(device) };

  if (source.dirty) {
    warnings.push(
      `Uncommitted changes here weren't measured: ${host} ran ${source.sha.slice(0, 12)}.`,
    );
  }

  await measureOnHost(
    { host, device, realChat: process.env.VISOR_BENCH_REAL },
    source.sha,
    result,
    progress,
  );
};

const compareOutcome = (outcome: Outcome, target: Result, only?: readonly Group[]) => {
  const { result } = outcome;

  outcome.warnings.unshift(...comparisonWarnings(target, result));

  if (!result.metrics.length) {
    return;
  }

  try {
    outcome.changes = compareResults(target, result, only);

    if (!outcome.reason && outcome.changes.some((change) => change.regressed)) {
      outcome.status = 'regressed';
    }
  } catch (error) {
    if (!outcome.reason) {
      outcome.status = 'refused';
      outcome.reason = errorMessage(error);
    }
  }
};

export const runBench = async (args: string[], quiet = false): Promise<Outcome> => {
  const log = quiet ? () => {} : console.log;
  const progress = quiet ? () => {} : console.error;
  const flags = parseFlags(args);
  const source = await readSource(root);
  const result = describeRun([], 0, loadavg()[0], source);

  if (flags.only && !flags.app) {
    result.focused = true;
  }

  const outcome: Outcome = { result, status: 'ok', changes: [], warnings: [], demoLog: [] };
  let target: Awaited<ReturnType<typeof comparisonTarget>> | undefined;
  let measuring = false;

  try {
    if (flags.compare !== undefined) {
      target = await comparisonTarget(flags.compare, flags);
    }

    measuring = true;

    if (flags.host === undefined) {
      await measureTimed(flags, outcome, source, progress);
    } else {
      await measureRemotely(flags.host, flags.device, outcome, source, progress);
    }

    assertMeasurementContract(result);
  } catch (error) {
    outcome.status = measuring && !(error instanceof MachineUnfit) ? 'failed' : 'refused';
    outcome.reason = errorMessage(error);
    result.metrics = result.metrics.filter((metric) => Number.isFinite(metric.value));
  }

  // After measuring, since an iPhone run learns where it ran as it measures.
  if (target) {
    compareOutcome(outcome, target.result, flags.only);
  }

  outcome.warnings.push(...conditionWarnings(result));

  if (result.metrics.length) {
    const path = join(RESULTS, `${runName(result)}.json`);

    await mkdir(RESULTS, { recursive: true });
    await Bun.write(path, `${JSON.stringify(result, null, 2)}\n`);
    log(`\n${path}`);
  }

  if (flags.record) {
    await recordResult(flags.history, result, outcome.status, outcome.changes);
  }

  report(outcome, flags.compare === undefined ? undefined : (target?.label ?? ''), log, progress);

  return outcome;
};

const APP_NAMES = { ios: 'iPhone', mac: 'Mac' } as const;

const withoutUnfit = (results: Result[]) => {
  const refused = results.flatMap(({ date, machine }) => {
    const reasons = machine.state ? unfit(machine) : ["the machine's state wasn't recorded"];

    return reasons.length ? [{ date, reasons }] : [];
  });

  for (const { date, reasons } of refused) {
    console.log(`Left out the run of ${date}: ${reasons.join('; ')}.`);
  }

  const unfitDates = new Set(refused.map(({ date }) => date));

  return results.filter(({ date }) => !unfitDates.has(date));
};

const writeBaseline = async (
  runs: number,
  baseline: string,
  app: AppLane | undefined,
  lighthouse: boolean,
  device: string | undefined,
) => {
  const all = await Promise.all((await resultFiles()).map(readResult));

  const full = all.filter((result) => {
    if (app) {
      return result.machine.platform === appPlatform(app, device);
    }

    if (lighthouse) {
      return isLighthouse(result);
    }

    return !result.focused && !appOf(result);
  });

  const kind = app ? APP_NAMES[app] : lighthouse ? 'Lighthouse' : 'full';
  const only = app ? ` --only ${app}` : lighthouse ? ' --only lighthouse' : '';
  const latest = full.at(-1) ?? fail(`No ${kind} runs yet. Run bun run bench${only} first.`);

  const { sha } = latest;
  const measuredHere = full.filter((result) => result.sha === sha);

  const fit = app ? withoutUnfit(measuredHere) : measuredHere;
  const results = fit.slice(-runs);

  if (results.length < runs) {
    fail(
      `perf/results has ${results.length} of the ${runs} ${kind} runs of ${sha.slice(0, 12)}${fit.length < measuredHere.length ? ', not counting those left out' : ''}.`,
    );
  }

  const combined = combineRuns(results);

  console.log(formatSpreads(results, combined));
  console.log(
    `\nRecorded conditions: ${results.map(({ dirty, machine }) => `dirty=${dirty}, load=${machine.load} on ${machine.cores} cores`).join('; ')}`,
  );

  if (combined.dirty || combined.machine.load > combined.machine.cores) {
    console.log('Warning: baseline includes dirty or busy measurements; timings may be noisy.');
  }

  await Bun.write(baseline, `${JSON.stringify(combined, null, 2)}\n`);
  console.log(
    `\n${baseline} now holds the medians of ${runs} runs of ${sha.slice(0, 12)}${results.some((result) => result.dirty) ? ', with uncommitted changes' : ''}. Review and commit it.`,
  );
};

if (import.meta.main) {
  await withSignalCleanup(async () => {
    const [command, ...rest] = process.argv.slice(2);

    if (command === 'micro') {
      if (rest.length) {
        fail('bench:micro takes no options.');
      }

      console.log((await runMicroBenchmarks()).table);
    } else if (command === 'baseline') {
      const { runs, baseline, app, lighthouse, device } = parseLocalFlags(rest);

      await writeBaseline(runs, baseline, app, lighthouse, device);
    } else if (command === 'report') {
      const flags = parseLocalFlags(rest);

      console.log(await formatHistory(flags.history, flags.last, flags.app));
    } else {
      const args = process.argv.slice(2);
      const outcome = await runBench(args);

      if (outcome.reason) {
        process.exitCode = 2;
      } else if (
        outcome.changes.some((change) => change.regressed) &&
        !args.includes('--no-fail')
      ) {
        process.exitCode = 1;
      }
    }
  }).catch((error: unknown) => {
    console.error(`bench: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  });
}
