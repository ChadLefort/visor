import { expect, it } from 'bun:test';

it('starts the source launcher', async () => {
  const child = Bun.spawn([process.execPath, 'apps/cli/bin/visor.ts', '--version'], {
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
});
