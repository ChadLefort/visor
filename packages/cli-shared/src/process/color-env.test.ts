import { afterEach, describe, expect, it } from 'bun:test';

import {
  normalizeSubprocessColorEnv,
  stripConflictingColorEnv,
} from '@visor/cli-shared/process/color-env';

const baseEnv = {
  PATH: '/usr/bin',
  FORCE_COLOR: '0',
  NO_COLOR: '1',
  NODE_DISABLE_COLORS: '1',
} satisfies NodeJS.ProcessEnv;

afterEach(() => {
  delete process.env.NO_COLOR;
  delete process.env.FORCE_COLOR;
});

describe('stripConflictingColorEnv', () => {
  it('removes NO_COLOR and NODE_DISABLE_COLORS', () => {
    const result = stripConflictingColorEnv(baseEnv);

    expect(result).toEqual({ PATH: '/usr/bin', FORCE_COLOR: '0' });
    expect(result.NO_COLOR).toBeUndefined();
    expect(result.NODE_DISABLE_COLORS).toBeUndefined();
  });
});

describe('normalizeSubprocessColorEnv', () => {
  it('strips suppressors and inherited disable FORCE_COLOR values', () => {
    const result = normalizeSubprocessColorEnv(baseEnv);

    expect(result).toEqual({ PATH: '/usr/bin' });
  });

  it('applies overrides after normalization', () => {
    const result = normalizeSubprocessColorEnv(baseEnv, { FORCE_COLOR: '1' });

    expect(result).toEqual({ PATH: '/usr/bin', FORCE_COLOR: '1' });
    expect(result.NO_COLOR).toBeUndefined();
  });
});
