import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from '../repo';
import { APPLE, xcodebuildArgs, xcodeEnv } from './xcode';

export const env = xcodeEnv();

export const xcodebuild = (
  scheme: string,
  action: string,
  args: string[],
  extra: Record<string, string> = {},
) => {
  const ran = Bun.spawnSync(['xcodebuild', ...xcodebuildArgs(action, scheme, args)], {
    cwd: ROOT,
    env: { ...env, ...extra },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const log = `${ran.stdout.toString()}\n${ran.stderr.toString()}`;

  if (ran.exitCode !== 0) {
    const worth = log.split('\n').filter((line) => /error:|failed|\*\* .+ \*\*/i.test(line));

    throw new Error(`xcodebuild ${action} failed:\n${worth.slice(-40).join('\n')}`);
  }

  return log;
};

export const BENCH_APP = ['-xcconfig', `${APPLE}/Bench.xcconfig`];

// oxlint-disable-next-line visor/comments -- the bench's launch arguments are read only in Debug builds; Debug with -O keeps DEBUG set
// The benches drive the demo through launch arguments only a Debug build reads, so they build Debug
// with Release's optimization, which leaves DEBUG set.
export const OPTIMIZED = ['SWIFT_OPTIMIZATION_LEVEL=-O', 'SWIFT_COMPILATION_MODE=wholemodule'];

export const bytesIn = (path: string): number =>
  readdirSync(path, { withFileTypes: true }).reduce((total, entry) => {
    const inner = join(path, entry.name);

    if (entry.isDirectory()) return total + bytesIn(inner);

    return total + (entry.isFile() ? statSync(inner).size : 0);
  }, 0);
