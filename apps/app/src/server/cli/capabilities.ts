import { readCliCapabilities } from '@visor/shared/cli/cli-capabilities';
import type { CliCapabilities } from '@visor/shared/cli/cli-capabilities';

import { cliBuild } from '~/server/cli/executable';
import { capture } from '~/server/processes/capture';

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

  // Stopped by the timeout, or by anything else, says nothing about what this build offers.
  if (signal !== null && !overLimit) throw new Error(`visor capabilities stopped by ${signal}.`);

  if (!ok) return undefined;

  try {
    return JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as unknown;
  } catch {
    // An older CLI answers an unknown command with text, which reads as having no probe.

    return undefined;
  }
};

export const createCliCapabilities = () => {
  let cached: { build: string; answer: Promise<CliCapabilities> } | undefined;

  return async (): Promise<CliCapabilities> => {
    const current = await cliBuild();

    if (!current) return MISSING;

    const { executable, build } = current;

    if (cached?.build !== build) {
      const entry = {
        build,
        answer: probe(executable).then(readCliCapabilities, () => {
          // Forgotten, so the next read asks again rather than hiding deploys until a restart.
          if (cached === entry) cached = undefined;

          return MISSING;
        }),
      };

      cached = entry;
    }

    return cached.answer;
  };
};

export type CliCapabilitiesReader = ReturnType<typeof createCliCapabilities>;
