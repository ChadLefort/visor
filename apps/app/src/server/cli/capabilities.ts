import { type CliCapabilities, readCliCapabilities } from '@visor/shared/cli-capabilities';

import { cliBuild, cliExecutable } from '@/server/cli/executable';
import { capture } from '@/server/processes/capture';

/**
 * Asks a CLI what it offers and hands back its answer, still unchecked. It throws when the probe
 * didn't run its course, like one stopped for taking too long, so it's asked again later.
 */
export type CapabilitiesProbe = (executable: string) => Promise<unknown>;

const MISSING: CliCapabilities = { status: 'missing' };

// The probe only prints a line, so a CLI that takes longer, like an older one that doesn't know it,
// isn't going to answer.
const PROBE_TIMEOUT = 5000;
const PROBE_LIMIT = 64 * 1024;

export const capabilitiesProbe =
  (timeout: number): CapabilitiesProbe =>
  async (executable) => {
    const { ok, stdout, signal, overLimit } = await capture([executable, 'capabilities'], {
      timeout,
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

/**
 * What Visor's own CLI offers, asked once per build of it: a rebuilt or updated binary is asked
 * again, and so is one whose probe didn't finish. No CLI, or one from before the probe, offers
 * nothing.
 */
export const createCliCapabilities = (
  find: () => string = () => cliExecutable(),
  run: CapabilitiesProbe = capabilitiesProbe(PROBE_TIMEOUT),
) => {
  let cached: { build: string; answer: Promise<CliCapabilities> } | undefined;

  return async (): Promise<CliCapabilities> => {
    const current = await cliBuild(find);

    if (!current) return MISSING;

    const { executable, build } = current;

    if (cached?.build !== build) {
      const entry = {
        build,
        answer: run(executable).then(readCliCapabilities, () => {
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
