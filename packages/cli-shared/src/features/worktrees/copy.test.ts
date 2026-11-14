import { afterEach, describe, expect, it, mock } from 'bun:test';

await mock.module('@visor/cli-shared/utils/shell', () => ({
  runCapture: mock(),
}));

const { mkdir, mkdtemp, readFile, rm, symlink, writeFile } = await import('node:fs/promises');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');

describe('copySetupFiles', () => {
  afterEach(() => {
    mock.restore();
  });

  it('leaves what the branch already has alone, and never writes through a link it tracks', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');

    (runCapture as ReturnType<typeof mock>).mockResolvedValue({
      exitCode: 0,
      stdout: '',
      stderr: '',
    });

    const tempRoot = await mkdtemp(join(tmpdir(), 'visor-worktree-copy-'));
    const srcRepo = join(tempRoot, 'repo');
    const dstDir = join(tempRoot, 'worktree');

    try {
      await mkdir(srcRepo);
      await mkdir(dstDir);
      await writeFile(join(srcRepo, '.env'), 'MAIN=secret\n');
      await writeFile(join(srcRepo, '.env.local'), 'LOCAL=secret\n');
      await writeFile(join(dstDir, '.env'), 'TRACKED=true\n');
      await symlink(join(tempRoot, 'elsewhere'), join(dstDir, '.env.local'));

      const { copySetupFiles } = await import('@visor/cli-shared/features/worktrees/copy');

      expect(await copySetupFiles(srcRepo, dstDir)).toEqual({ ok: true, data: undefined });
      expect(await readFile(join(dstDir, '.env'), 'utf8')).toBe('TRACKED=true\n');
      expect(await Bun.file(join(tempRoot, 'elsewhere')).exists()).toBe(false);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('copies local env files and symlinks bootstrap directories from the main repo', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');
    const mockRunCapture = runCapture as ReturnType<typeof mock>;

    mockRunCapture.mockResolvedValue({
      exitCode: 0,
      stdout: '',
      stderr: '',
    });

    const tempRoot = await mkdtemp(join(tmpdir(), 'visor-worktree-test-'));
    const srcRepo = join(tempRoot, 'repo');
    const dstDir = join(tempRoot, 'worktree');

    try {
      await mkdir(srcRepo, { recursive: true });
      await mkdir(dstDir, { recursive: true });
      await writeFile(join(dstDir, 'CLAUDE.md'), '# Independent Claude guidance\n');
      await mkdir(join(dstDir, 'apps', 'client'), { recursive: true });
      await writeFile(join(dstDir, 'apps', 'client', 'CLAUDE.md'), '# Nested Claude guidance\n');
      await writeFile(join(srcRepo, 'AGENTS.md'), '# Agents\n');
      // The repository tracks its editor settings, so the new checkout already has them.
      await mkdir(join(srcRepo, '.vscode'), { recursive: true });
      await mkdir(join(dstDir, '.vscode'), { recursive: true });
      await writeFile(join(dstDir, '.vscode', 'settings.json'), '{"own":true}\n');
      await mkdir(join(srcRepo, '.codex'), { recursive: true });
      await writeFile(join(srcRepo, '.codex', 'settings.json'), '{"example":true}\n');
      await mkdir(join(srcRepo, '.pi'), { recursive: true });
      await writeFile(join(srcRepo, '.pi', 'config.json'), '{"agent":"pi"}\n');
      await writeFile(join(srcRepo, 'react-doctor.config.json'), '{"rules":{}}\n');
      await writeFile(join(srcRepo, '.env.local'), 'ROOT=true\n');
      await mkdir(join(srcRepo, 'apps', 'client'), { recursive: true });
      await writeFile(join(srcRepo, 'agent-guidance.md'), '# Nested agents\n');
      await symlink('../../agent-guidance.md', join(srcRepo, 'apps', 'client', 'AGENTS.md'));
      await writeFile(join(srcRepo, 'apps', 'client', '.env.qa.local'), 'QA=true\n');
      await writeFile(join(srcRepo, 'apps', 'client', '.env.test'), 'TEST=true\n');
      await mkdir(join(srcRepo, 'node_modules', 'pkg'), { recursive: true });
      await writeFile(join(srcRepo, 'node_modules', 'pkg', '.env.local'), 'IGNORE=true\n');
      await mkdir(join(srcRepo, '.git', 'hooks'), { recursive: true });
      await writeFile(join(srcRepo, '.git', 'hooks', '.env.local'), 'IGNORE=true\n');

      const { copySetupFiles } = await import('@visor/cli-shared/features/worktrees/copy');
      const result = await copySetupFiles(srcRepo, dstDir);

      expect(result).toEqual({ ok: true, data: undefined });

      expect(await readFile(join(dstDir, '.env.local'), 'utf8')).toBe('ROOT=true\n');
      expect(await readFile(join(dstDir, 'apps', 'client', '.env.qa.local'), 'utf8')).toBe(
        'QA=true\n',
      );
      expect(await readFile(join(dstDir, 'apps', 'client', '.env.test'), 'utf8')).toBe(
        'TEST=true\n',
      );
      expect(await readFile(join(dstDir, 'CLAUDE.md'), 'utf8')).toBe(
        '# Independent Claude guidance\n',
      );
      expect(await readFile(join(dstDir, 'apps', 'client', 'CLAUDE.md'), 'utf8')).toBe(
        '# Nested Claude guidance\n',
      );

      const lnCalls = (mockRunCapture.mock.calls as Array<[string, string[]]>).filter(
        (call) => call[0] === 'ln',
      );

      expect(lnCalls).toEqual(
        expect.arrayContaining([
          ['ln', ['-sn', join(srcRepo, 'AGENTS.md'), join(dstDir, 'AGENTS.md')]],
          [
            'ln',
            [
              '-sn',
              join(srcRepo, 'apps', 'client', 'AGENTS.md'),
              join(dstDir, 'apps', 'client', 'AGENTS.md'),
            ],
          ],
          ['ln', ['-sn', join(srcRepo, '.codex'), join(dstDir, '.codex')]],
          ['ln', ['-sn', join(srcRepo, '.pi'), join(dstDir, '.pi')]],
          [
            'ln',
            [
              '-sn',
              join(srcRepo, 'react-doctor.config.json'),
              join(dstDir, 'react-doctor.config.json'),
            ],
          ],
        ]),
      );

      const symlinkTargets = lnCalls.map(([, args]) => args.at(-1));

      expect(symlinkTargets).not.toContain(join(dstDir, 'CLAUDE.md'));
      expect(symlinkTargets).not.toContain(join(dstDir, '.vscode'));
      expect(await readFile(join(dstDir, '.vscode', 'settings.json'), 'utf8')).toBe(
        '{"own":true}\n',
      );
      expect(symlinkTargets).not.toContain(join(dstDir, 'apps', 'client', 'CLAUDE.md'));

      const cpCalls = (mockRunCapture.mock.calls as Array<[string, string[]]>).filter(
        (call) => call[0] === 'cp',
      );

      expect(cpCalls).toHaveLength(0);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});
