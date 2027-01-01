import { expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

it('removes the temp home and waits for Chrome after startup fails', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'demo-startup-probe-'));
  const chrome = join(directory, 'chrome');
  const marker = join(directory, 'child.json');
  const preload = join(directory, 'preload.ts');
  let child: { pid: number; root: string } | undefined;
  let gone = false;

  try {
    await Bun.write(
      chrome,
      `#!${process.execPath}
      const profile = process.argv.find((arg) => arg.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
      await Bun.write(${JSON.stringify(marker)}, JSON.stringify({ pid: process.pid, root: profile.slice(0, -7) }));
      const { port } = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => Response.json({}) });
      await Bun.write(profile + '/DevToolsActivePort', port + '\\n/devtools/browser/probe');
    `,
    );
    await chmod(chrome, 0o755);
    await Bun.write(
      preload,
      `
      Bun.plugin({ name: 'failed-demo-startup', setup(build) {
        build.onResolve({ filter: /^(vite|\\.\\.?\\/)/ }, ({ path, importer }) => importer.endsWith('/src/dev-demo.ts') && !['./demo/arguments', './demo/clock', './demo/idle'].includes(path) ? { path, namespace: 'probe' } : undefined);
        build.onLoad({ filter: /.*/, namespace: 'probe' }, () => ({ loader: 'js', contents: \`
          export default () => ({});
          export const closeRuntime = async () => {};
          export const startDemoSite = () => Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
          export const startDemoSites = () => ({ servers: [], stop: async () => [] });
          export const demoStories = () => ({});
          export const CHAMBERS = 'test-chambers';
          export const createDemoRepository = async () => { throw new Error('injected startup failure'); };
        \` }));
      } });
    `,
    );

    const probe = Bun.spawn(
      [process.execPath, '--preload', preload, 'src/dev-demo.ts', '--no-open'],
      {
        cwd: resolve(import.meta.dir, '../..'),
        env: { ...process.env, CHROME_BIN: chrome },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const error = await new Response(probe.stderr).text();

    expect(await probe.exited).not.toBe(0);
    expect(error).toContain('injected startup failure');
    child = await Bun.file(marker).json();
    expect(child).toBeDefined();
    expect(() => process.kill(child!.pid, 0)).toThrow();
    gone = true;
    expect(existsSync(child!.root)).toBe(false);
  } finally {
    if (child) {
      if (!gone) {
        try {
          process.kill(child.pid, 'SIGKILL');
        } catch (error) {
          expect(error).toMatchObject({ code: 'ESRCH' });
        }
      }

      await rm(child.root, { recursive: true, force: true });
    }

    await rm(directory, { recursive: true, force: true });
  }
});
