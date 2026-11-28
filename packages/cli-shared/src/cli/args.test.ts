import { describe, expect, it } from 'bun:test';

import { passthroughArgs } from '@visor/cli-shared/cli/args';

describe('passthroughArgs', () => {
  const verify = { values: ['base'], booleans: ['last-commit'] };
  const target = { values: ['env'], booleans: ['open'], positionals: 1 };

  it("keeps the command's own flags away from the tool it runs", () => {
    expect(passthroughArgs(['--last-commit'], verify)).toEqual([]);
    expect(passthroughArgs(['--base', 'main', '--exclude', 'x'], verify)).toEqual([
      '--exclude',
      'x',
    ]);
    expect(passthroughArgs(['--base=main', '--parallel=2'], verify)).toEqual(['--parallel=2']);
  });

  it('drops the leading positionals and passes the rest of a target command', () => {
    expect(passthroughArgs(['test', '--watch', '--env', 'qa'], target)).toEqual(['--watch']);
    expect(passthroughArgs(['test', 'src/a.test.ts', '--open'], target)).toEqual(['src/a.test.ts']);
  });

  it("passes everything after -- untouched, even the command's own flags", () => {
    expect(passthroughArgs(['e2e', '--', 'spec.ts', '--env', 'x'], target)).toEqual([
      'spec.ts',
      '--env',
      'x',
    ]);
  });
});
