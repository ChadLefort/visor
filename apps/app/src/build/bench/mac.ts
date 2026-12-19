import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HEAVY_CHAT_TITLE } from '~/demo/heavy-chat/history';
import { LONG_CHAT_TITLE } from '~/demo/long-chat';

import { root } from './build';
import { macMetrics } from './mac-metrics';
import { runChild } from './process';

const runMacBench = (args: string[]) =>
  runChild('The Mac bench', [process.execPath, 'run', '--cwd', '../..', 'mac:bench', ...args], {
    cwd: root,
    env: process.env,
  });

export const buildMac = async () => {
  await runMacBench(['build']);
};

export const measureMac = async (origin: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-mac-bench-'));
  const out = join(directory, 'measurements.json');

  try {
    const output = await runMacBench([
      'test',
      '--server',
      origin,
      '--chat',
      LONG_CHAT_TITLE,
      '--heavy-chat',
      HEAVY_CHAT_TITLE,
      '--out',
      out,
    ]);

    if (!(await Bun.file(out).exists())) {
      throw new Error(`The Mac bench wrote no measurements:\n${output.slice(-2000)}`);
    }

    return macMetrics(await Bun.file(out).json());
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};
