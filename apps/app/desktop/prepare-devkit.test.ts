import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('checks prepared SDK types without invoking preparation and skips absent types', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desktop-check-'));
  const script = join(root, 'desktop/prepare-devkit.ts');

  try {
    await Bun.write(script, await Bun.file(join(import.meta.dir, 'prepare-devkit.ts')).text());
    await Bun.write(join(root, 'desktop/stage-cache.ts'), 'export const hutchHome = "unused";');
    await mkdir(join(root, 'node_modules/@visor'), { recursive: true });
    await symlink(
      join(import.meta.dir, '../../../packages/shared'),
      join(root, 'node_modules/@visor/shared'),
    );
    await Bun.write(join(root, 'desktop/tsconfig.json'), JSON.stringify({ include: ['input.ts'] }));
    await Bun.write(join(root, 'desktop/input.ts'), 'const value: string = 1;');

    const run = async () => {
      const child = Bun.spawn([process.execPath, script, '--check-if-prepared'], {
        cwd: root,
        env: process.env,
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);

      return { stdout, stderr, code };
    };

    const skipped = await run();

    expect(skipped.code).toBe(0);
    expect(skipped.stdout.trim().split('\n')).toHaveLength(1);
    expect(skipped.stdout).toContain('skipped');
    expect(skipped.stderr).toBe('');
    await Bun.write(join(root, '.hutch/devkit/api/sdks/main/index.ts'), '');

    const checked = await run();

    expect(checked.code).not.toBe(0);
    expect(checked.stdout + checked.stderr).toContain('not assignable');
    expect(checked.stdout + checked.stderr).not.toContain('electrobun');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
