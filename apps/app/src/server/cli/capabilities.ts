import { readCliCapabilities } from '@visor/shared/cli/cli-capabilities';
import type { CliCapabilities } from '@visor/shared/cli/cli-capabilities';

import { capture } from '~/lib/processes/capture';
import { createPromiseCache } from '~/server/cache/promises';
import { cliBuild } from '~/server/cli/executable';

const MISSING: CliCapabilities = { status: 'missing' };

// The probe only prints a line, so a CLI that takes longer, like an older one that doesn't know it,
// isn't going to answer.
const PROBE_TIMEOUT = 5000;
const PROBE_LIMIT = 64 * 1024;

const probe = async (executable: string) => {
  const { ok, stdout, signal, overLimit } = await capture([executable, 'capabilities'], {
    timeout: PROBE_TIMEOUT,
    maxBuffer: PROBE_LIMIT,
    stderr: 'ignore',
  });

  if (signal !== null && !overLimit) throw new Error(`visor capabilities stopped by ${signal}.`);

  if (!ok) return undefined;

  try {
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as unknown;
  } catch {
    return undefined;
  }
};

export const createCliCapabilities = () => {
  const answers = createPromiseCache<string, CliCapabilities>();

  return async (): Promise<CliCapabilities> => {
    const current = await cliBuild();

    if (!current) return MISSING;

    return answers
      .read(current.build, () => probe(current.executable).then(readCliCapabilities))
      .catch(() => MISSING);
  };
};

export type CliCapabilitiesReader = ReturnType<typeof createCliCapabilities>;
