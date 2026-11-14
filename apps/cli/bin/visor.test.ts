import { expect, it } from 'bun:test';

// A shell can still export the variables that once picked a build; the launcher doesn't read them.
it.each([{}, { VISOR_CLI: 'team' }, { VISOR_EDITION: 'personal' }])(
  'starts the source launcher with %o set',
  async (inherited) => {
    const child = Bun.spawn([process.execPath, 'apps/cli/bin/visor.ts', '--version'], {
      env: { ...process.env, ...inherited },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code).toBe(0);
    expect(stdout.trim()).not.toBe('');
    expect(stderr).toBe('');
  },
);
