import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { REACT_DEVELOPMENT } from '@visor/shared/build/production-build';

import { buildCli, bundleCli, cliTarget } from './cli-build';
import { duplicatePackages } from './duplicate-packages';
import { nativeDefines } from './native-libc';

it.each(['glibc', 'musl'])(
  'embeds %s assets without resolving the foreign libc package',
  async (libc) => {
    const root = await mkdtemp(join(tmpdir(), 'pi-cli-build-'));
    const source = join(root, 'source');
    const outdir = join(root, 'out');
    const foreign = libc === 'glibc' ? 'musl' : 'glibc';

    try {
      await mkdir(source);
      await writeFile(join(source, 'native.bin'), `${libc} native fixture`);
      await writeFile(
        join(source, `${libc}.ts`),
        `import asset from './native.bin' with { type: 'file' }; export default asset;`,
      );
      await writeFile(
        join(source, 'index.ts'),
        `const native = process.env.OPENTUI_LIBC === 'musl'
        ? await import('./musl.ts')
        : await import('./glibc.ts');
      console.log(await Bun.file(native.default).text());`,
      );

      const result = await Bun.build({
        entrypoints: [join(source, 'index.ts')],
        target: 'bun',
        define: nativeDefines('linux', {
          header: libc === 'glibc' ? { glibcVersionRuntime: '2.39' } : {},
        }),
        outdir,
        throw: false,
      });

      expect(result.logs).toEqual([]);
      expect(result.success).toBe(true);
      await rm(source, { recursive: true });

      const child = Bun.spawn([process.execPath, join(outdir, 'index.js')], {
        cwd: outdir,
        env: { ...process.env, OPENTUI_LIBC: foreign },
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);

      expect(stderr).toBe('');
      expect(exitCode).toBe(0);
      expect(stdout.trim()).toBe(`${libc} native fixture`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

const progressBar = resolve(import.meta.dir, 'progress-bar.fixture.tsx');

const compiled = async (root: string) => {
  const outfile = join(root, process.platform === 'win32' ? 'fixture.exe' : 'fixture');

  await buildCli({ entrypoint: progressBar, outfile });

  return { artifact: outfile, command: [outfile] };
};

const bundled = async (root: string) => {
  const outdir = join(root, 'visor-cli');

  await bundleCli({ entrypoint: progressBar, outdir });

  const artifact = join(outdir, 'visor.js');

  return { artifact, command: [process.execPath, artifact] };
};

it.each([
  ['compiled', compiled],
  ['bundled', bundled],
])("runs React's production build, state and effects intact, in the %s TUI", async (_, build) => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-react-'));

  try {
    const { artifact, command } = await build(root);
    const child = Bun.spawn(command, { cwd: root, stdout: 'pipe', stderr: 'ignore' });
    const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);

    expect(exitCode).toBe(0);
    // SSR output left the bar at its initial 0% and dropped the effect that animates it.
    expect(stdout).toBe('████░░░░░░  42%');
    expect((await Bun.file(artifact).text()).includes(REACT_DEVELOPMENT)).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('finds a bundle’s native files beside it when it runs from another directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-bundle-'));
  const source = join(root, 'source');
  const outdir = join(root, 'app/visor-cli');
  const elsewhere = join(root, 'elsewhere');

  try {
    await mkdir(source);
    await mkdir(elsewhere);
    await writeFile(join(source, 'native.wasm'), 'native fixture');
    await writeFile(
      join(source, 'index.ts'),
      `import native from './native.wasm' with { type: 'file' };
      console.log(await Bun.file(native).text());`,
    );

    await bundleCli({ entrypoint: join(source, 'index.ts'), outdir });
    await rm(source, { recursive: true });

    const child = Bun.spawn([process.execPath, join(outdir, 'visor.js')], {
      cwd: elsewhere,
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe('native fixture');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('highlights code from the bundle’s minified parser worker', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-highlight-'));
  const outdir = join(root, 'visor-cli');

  try {
    await bundleCli({ entrypoint: resolve(import.meta.dir, 'highlight.fixture.ts'), outdir });

    const child = Bun.spawn([process.execPath, join(outdir, 'visor.js')], {
      cwd: root,
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(exitCode).toBe(0);
    expect(Number(stdout)).toBeGreaterThan(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('minifies the bundle without a sourcemap, keeping the names code reads at runtime', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-cli-minify-'));
  const entrypoint = join(root, 'index.ts');
  const outdir = join(root, 'visor-cli');

  try {
    await writeFile(
      entrypoint,
      `class VisorRefusal extends Error {}
      function StatusBanner() {}
      const describe = (reason: string) => {
        const refusal = \`refused: \${reason}\`;
        return refusal;
      };
      console.log(new VisorRefusal().constructor.name, StatusBanner.name, describe(process.argv[2]));`,
    );

    await bundleCli({ entrypoint, outdir });

    const bundle = await readFile(join(outdir, 'visor.js'), 'utf8');

    const child = Bun.spawn([process.execPath, join(outdir, 'visor.js'), 'no'], {
      stdout: 'pipe',
    });

    expect(await new Response(child.stdout).text()).toBe('VisorRefusal StatusBanner refused: no\n');
    expect(bundle).not.toMatch(/\n\s+/);
    expect(bundle).not.toContain('sourceMappingURL');
    expect(await readdir(outdir)).toEqual(['visor.js']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const outsideEntry = async (root: string, ownReact: boolean) => {
  const entry = join(root, 'my-visor/src/index.ts');
  const shared = JSON.stringify(resolve(import.meta.dir, 'shared-react.fixture.ts'));

  await mkdir(dirname(entry), { recursive: true });

  if (ownReact) {
    const react = join(root, 'my-visor/node_modules/react');

    await mkdir(react, { recursive: true });
    await writeFile(join(react, 'package.json'), '{"name":"react","main":"index.js"}');
    await writeFile(join(react, 'index.js'), "export const version = 'own';\n");
  }

  await writeFile(
    entry,
    ownReact
      ? `import { version } from ${shared};\nimport { version as own } from 'react';\nconsole.log(version, own);\n`
      : "console.log('built');\n",
  );

  return entry;
};

it('refuses a real build that carries two copies of React, and keeps the visor that was there', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-cli-duplicate-'));
  const outfile = join(root, 'bin/visor');

  try {
    await mkdir(dirname(outfile));
    await writeFile(outfile, 'the previous visor');

    const error = await buildCli({ entrypoint: await outsideEntry(root, true), outfile }).catch(
      (error: unknown) => error,
    );

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain('more than one copy of react');
    expect(String(error)).toContain('my-visor/node_modules/react');
    expect(String(error)).toMatch(/[^-]node_modules\/react/);
    expect(await readFile(outfile, 'utf8')).toBe('the previous visor');
    expect(await readdir(dirname(outfile))).toEqual(['visor']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('replaces the visor that was there once a build passes, leaving nothing beside it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-cli-replace-'));
  const outfile = join(root, 'bin/visor');

  try {
    await mkdir(dirname(outfile));
    await writeFile(outfile, 'the previous visor');
    await buildCli({ entrypoint: await outsideEntry(root, false), outfile });

    const child = Bun.spawn([outfile], { cwd: root, stdout: 'pipe' });

    expect(await new Response(child.stdout).text()).toBe('built\n');
    expect(await readdir(dirname(outfile))).toEqual(['visor']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const installed = (name: string) => JSON.stringify(Bun.fileURLToPath(import.meta.resolve(name)));

it('links named imports of the modules it stands in for in a compiled build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-cli-stand-ins-'));
  const entry = join(root, 'entry.js');
  const outfile = join(root, 'visor');

  try {
    await writeFile(
      entry,
      `import { BedrockRuntimeClient } from ${installed('@aws-sdk/client-bedrock-runtime')};
      import { GoogleGenAI } from ${installed('@google/genai')};
      import hljs from ${installed('highlight.js')};
      import { render } from ${installed('lovely-mermaid')};
      import { AzureOpenAI } from ${installed('openai')};

      const refusal = (create) => {
        try {
          create();
          return 'ran';
        } catch (error) {
          return error.message;
        }
      };

      console.log(JSON.stringify({
        rendered: typeof render('graph TD; A-->B'),
        highlighted: typeof hljs.highlight('const a = 1;', { language: 'typescript' }),
        refusals: [
          refusal(() => new GoogleGenAI({})),
          refusal(() => new BedrockRuntimeClient({})),
          refusal(() => new AzureOpenAI({})),
        ],
      }));`,
    );
    await buildCli({ entrypoint: entry, outfile });

    const child = Bun.spawn([outfile], { cwd: root, stdout: 'pipe', stderr: 'pipe' });

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({
      rendered: 'function',
      highlighted: 'function',
      refusals: Array(3).fill("visor doesn't run this."),
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('does not autoload .env files from the working directory in compiled builds', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-cli-no-dotenv-'));
  const entry = join(root, 'entry.ts');
  const outfile = join(root, 'visor');

  try {
    await writeFile(entry, 'console.log(process.env.VISOR_DOTENV_LEAK ?? "clean");\n');
    await writeFile(join(root, '.env'), 'VISOR_DOTENV_LEAK=leaked\n');
    await buildCli({ entrypoint: entry, outfile });

    const child = Bun.spawn([outfile], { cwd: root, stdout: 'pipe', stderr: 'pipe' });

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe('clean');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const root = resolve(import.meta.dir, '../../..');
const dist = resolve(root, 'apps/cli/dist/visor');

it("builds this repository's visor into this checkout", () => {
  expect(cliTarget({})).toEqual({
    entrypoint: resolve(root, 'apps/cli/src/index.ts'),
    outfile: dist,
    preflight: [{ folders: ['packages/cli-shared/src', 'apps/cli/src'], cwd: root }],
  });
  expect(cliTarget({}, 'stage/visor')).toEqual({
    entrypoint: resolve(root, 'apps/cli/src/index.ts'),
    outfile: resolve('stage/visor'),
    preflight: [{ folders: ['packages/cli-shared/src', 'apps/cli/src'], cwd: root }],
  });
});

it('builds a visor from an entry outside this repository, where VISOR_CLI_OUT says', () => {
  expect(
    cliTarget({ VISOR_CLI_ENTRY: '/outside/src/index.ts', VISOR_CLI_OUT: '/outside/bin/visor' }),
  ).toEqual({
    entrypoint: '/outside/src/index.ts',
    outfile: '/outside/bin/visor',
    preflight: [
      { folders: ['packages/cli-shared/src'], cwd: root },
      { folders: ['/outside/src'], cwd: '/outside/src' },
    ],
  });
  // Without an outfile it would replace this checkout's own visor, which Settings calls this checkout's.
  expect(() => cliTarget({ VISOR_CLI_ENTRY: '/outside/src/index.ts' })).toThrow(
    'VISOR_CLI_ENTRY needs VISOR_CLI_OUT',
  );
  expect(() =>
    cliTarget({ VISOR_CLI_ENTRY: '/outside/src/index.ts', VISOR_CLI_OUT: dist }),
  ).toThrow('VISOR_CLI_ENTRY needs VISOR_CLI_OUT');
  expect(cliTarget({ VISOR_CLI_ENTRY: '/outside/src/index.ts' }, 'out/visor').outfile).toBe(
    resolve('out/visor'),
  );
  expect(() => cliTarget({ VISOR_CLI_ENTRY: 'src/index.ts' })).toThrow(
    'VISOR_CLI_ENTRY has to be an absolute path',
  );
  expect(() => cliTarget({ VISOR_CLI_OUT: 'bin/visor' })).toThrow(
    'VISOR_CLI_OUT has to be an absolute path',
  );
});

const pidModules = async (entrypoint: string) => {
  const result = await Bun.build({
    entrypoints: [resolve(root, entrypoint)],
    target: 'bun',
    metafile: true,
    // OpenTUI's native packages for other platforms aren't installed here.
    external: ['@opentui/core-*'],
    throw: false,
  });

  expect(result.logs).toEqual([]);

  return Object.keys(result.metafile?.inputs ?? {});
};

it('bundles the generic provider and one copy of each shared package', async () => {
  const modules = await pidModules('apps/cli/src/index.ts');

  expect(modules.some((path) => path.includes('apps/cli/src/'))).toBe(true);
  expect(
    modules.some((path) => path.endsWith('packages/cli-shared/src/managed/generic-provider.ts')),
  ).toBe(true);
  expect(duplicatePackages(modules)).toEqual([]);
});

it('embeds bundled skills into bundled CLI output independent of the checkout', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'pi-cli-skills-'));

  try {
    const outdir = join(scratch, 'visor-cli');
    const entrypoint = join(scratch, 'entry.ts');

    await writeFile(
      entrypoint,
      `import { loadBundledSkills } from ${JSON.stringify(resolve(root, 'packages/cli-shared/src/features/skills/bundled.ts'))};
      console.log(JSON.stringify(loadBundledSkills().map(({ name, files }) => ({ name, files: Object.keys(files).sort() }))));`,
    );

    await bundleCli({ entrypoint, outdir });

    const child = Bun.spawn([process.execPath, join(outdir, 'visor.js')], {
      cwd: scratch,
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(exitCode).toBe(0);

    const embedded = JSON.parse(stdout) as { name: string; files: string[] }[];

    expect(embedded.map(({ name }) => name)).toContain('visor-cli');
    expect(embedded.find(({ name }) => name === 'visor-cli')?.files).toEqual([
      'SKILL.md',
      'references/commands.md',
      'references/worktrees.md',
    ]);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
