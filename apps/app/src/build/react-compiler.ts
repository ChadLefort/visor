import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { transform } from 'oxc-transform-react';
import type { ReactCompilerOptions } from 'oxc-transform-react';

export const reactCompilerOptions = {
  target: '19',
  reportDiagnostics: true,
} as const satisfies ReactCompilerOptions;

const root = resolve(import.meta.dir, '../../../..');

export const COMPILED_DIRECTORIES = [
  'apps/app/src',
  'packages/brand/src',
  'packages/editor/src',
  'packages/shared/src',
  'packages/ui/src',
];

const SOURCES = new Bun.Glob('**/*.{ts,tsx,js,jsx}');

const NOT_BUILT = /\.(?:test|fixture|stories|bench|browser|e2e|visual)\.[tj]sx?$|\.d\.ts$/;

// The plugin's own filter: only modules that might hold a component or hook go to the compiler.
const MIGHT_COMPILE = /forwardRef|memo|\b(?:[A-Z]|use[A-Z0-9])/;

const sourceFiles = (directory: string) =>
  [...SOURCES.scanSync({ cwd: directory })]
    .filter((path) => !NOT_BUILT.test(path) && !path.split('/').includes('node_modules'))
    .map((path) => join(directory, path));

export const compileDiagnostics = async (path: string, code: string) => {
  if (!MIGHT_COMPILE.test(code)) return [];

  const result = await transform(path, code, {
    jsx: { development: false, refresh: false },
    reactCompiler: reactCompilerOptions,
    sourcemap: false,
  });

  return result.errors.map(
    (error) =>
      `[plugin vite:react-compiler] ${path}\nReact Compiler: ${error.message}${error.codeframe ? `\n${error.codeframe}` : ''}`,
  );
};

export const checkReactCompiler = async (
  directories = COMPILED_DIRECTORIES.map((f) => join(root, f)),
) => {
  const files = directories.flatMap(sourceFiles);

  const found = await Promise.all(
    files.map(async (path) => compileDiagnostics(path, await readFile(path, 'utf8'))),
  );

  return { files: files.length, diagnostics: found.flat() };
};

if (import.meta.main) {
  const started = performance.now();
  const { files, diagnostics } = await checkReactCompiler();
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  for (const diagnostic of diagnostics) console.error(`${diagnostic}\n`);

  if (diagnostics.length > 0) {
    console.error(`React Compiler: ${diagnostics.length} diagnostics the build would fail on.`);
    process.exit(1);
  }

  console.log(`React Compiler: ${files} modules compile cleanly (${seconds} s).`);
}
