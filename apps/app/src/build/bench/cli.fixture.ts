import { mock } from 'bun:test';
import { join } from 'node:path';

import { parseMachineState } from './conditions/parse-machine-state';
import { measured } from './metrics';
import type { Result } from './metrics';

const options: {
  root: string;
  fail?: boolean;
  invalid?: boolean;
  busy?: boolean;
  changed?: boolean;
  heats?: boolean;
} = JSON.parse(process.env.BENCH_FIXTURE!);

const os = await import('node:os');

await mock.module('node:os', () => ({ ...os, loadavg: () => [options.busy ? 100_000 : 0, 0, 0] }));

const machineState = await import('./conditions/machine-state');
let measuring = false;

await mock.module('./conditions/machine-state', () => ({
  ...machineState,
  readMachineState: () => ({
    peakLoad: 1,
    lowPower: false,
    thermalPressure: options.heats && measuring ? 1 : 0,
    freeMemoryPercent: 60,
    swapBytes: 0,
  }),
}));
Bun.sleep = async () => {};
await mock.module('./build', () => ({
  root: options.root,
  buildApp: async () => {
    await Bun.write(join(options.root, 'built'), 'yes');
  },
  measureBundle: async () => [measured('bundle', 'bundle: total js', 5000)],
}));
await mock.module('./micro', () => ({ runMicroBenchmarks: async () => ({ metrics: [] }) }));
await mock.module('./endpoints', () => ({ measureEndpoints: async () => [] }));
await mock.module('./turn', () => ({ measureTurn: async () => [] }));
await mock.module('./frame', () => ({ measureFrame: async () => [] }));
await mock.module('./backend', () => ({ measureBackend: async () => [] }));
await mock.module('./visor', () => ({
  measureVisor: async () => {
    if (options.fail) throw new Error('later group failed');

    return [measured('visor', 'visor: startup', options.invalid ? Number.NaN : 10)];
  },
}));
await mock.module('./browser', () => ({
  closeBrowser: async () => {},
  measureLoads: async () => [],
  measureGrowth: async () => [],
  measureStreaming: async () => [],
}));
await mock.module('./shift', () => ({ measureShift: async () => [] }));
await mock.module('./interactions', () => ({ measureInteractions: async () => [] }));
await mock.module('./lighthouse', () => ({
  measureLighthouse: async () => [
    measured('lighthouse score', 'lighthouse: / desktop accessibility', 0.9),
  ],
}));
await mock.module('./ios', () => ({
  buildIos: async () => {},
  measureIos: async () => ({
    destination: { platform: 'iphonesimulator', name: 'iPhone 17 simulator', os: 'iOS 27.2' },
    metrics: [measured('ios timing', 'ios: cold launch', 400)],
  }),
}));
await mock.module('./mac/run', () => ({
  buildMac: async () => {},
  runMac: async () => {
    measuring = true;

    return {};
  },
}));

const beside = await import('./mac/beside');

await mock.module('./mac/beside', () => ({ ...beside, measureWebBeside: async () => [] }));

const macMetrics = await import('./mac/metrics');

await mock.module('./mac/metrics', () => ({
  ...macMetrics,
  macMetrics: () => ({
    destination: { os: 'macOS 27.2', name: 'a 2560x1410 window at 144.0 Hz' },
    metrics: [measured('mac timing', 'mac: cold launch', 900)],
    failed: [],
  }),
}));
await mock.module('./remote', () => ({
  measureOnHost: async (_remote: unknown, _sha: string, result: Result) => {
    result.machine.state = parseMachineState(
      'lowpowermode 0',
      'com.apple.system.thermalpressurelevel 0',
      '60\nused = 0.00M',
      1,
    );
    result.metrics.push(measured('ios timing', 'ios: cold launch', 500));
  },
}));
await mock.module('./server', () => ({
  seeded: async () => {},
  settle: async () => {},
  measureServer: async () => [],
  measureRender: async () => [],
  measureIdle: async () => [],
}));
await mock.module('./demo', () => ({
  startDemo: async (log: string[] = []) => {
    log.push(...Array.from({ length: 100 }, (_, index) => `demo startup line ${index}`));

    return { origin: 'fixture', stop: async () => {}, rss: async () => 200 * 1024 ** 2 };
  },
}));
let reads = 0;

await mock.module('./source', () => ({
  readSource: async () => ({
    sha: 'fixture',
    dirty: options.changed === true && reads++ > 0,
    sourceFingerprint: options.changed && reads > 1 ? 'after' : 'before',
  }),
}));

if (import.meta.main) {
  const [mode, ...args] = process.argv.slice(2);

  if (mode === 'nightly') {
    console.log(await (await import('./nightly-run')).runNightly(args));
  } else {
    const outcome = await (await import('./cli')).runBench(args);

    console.log(`OUTCOME:${JSON.stringify(outcome)}`);
  }
}
