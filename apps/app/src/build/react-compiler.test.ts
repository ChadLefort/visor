import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkReactCompiler } from './react-compiler';

const FIXTURES = {
  'boxes.ts': `export type Box = { area: number };

export const boxOf = (size: number): Box => ({ get area() { return size * size; } });
`,
  'RefInRender.tsx': `import { useRef } from 'react';

export function RefInRender() {
  const count = useRef(0);
  return <span>{count.current}</span>;
}
`,
  'GetterInRender.tsx': `export function GetterInRender({ size }: { size: number }) {
  const box = { get area() { return size * size; } };
  return <span>{box.area}</span>;
}
`,
  'LayoutCanvas.test.tsx': `export function Probe() { let seen = false; const on = () => { seen ||= true; }; return <i onClick={on}>{String(seen)}</i>; }
`,
};

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'react-compiler-'));

  await Promise.all(
    Object.entries(FIXTURES).map(([name, code]) => Bun.write(join(directory, 'web', name), code)),
  );
});

afterEach(() => rm(directory, { recursive: true, force: true }));

const diagnosticsFor = (diagnostics: string[], name: string) =>
  diagnostics.filter((diagnostic) =>
    diagnostic.startsWith(`[plugin vite:react-compiler] ${join(directory, 'web', name)}\n`),
  );

it('fails a component the build would refuse, naming the file, the line and the message', async () => {
  const { files, diagnostics } = await checkReactCompiler([directory]);

  expect(files).toBe(3);

  const [getter] = diagnosticsFor(diagnostics, 'GetterInRender.tsx');

  expect(getter).toContain('Handle get functions in ObjectExpression');
  expect(getter).toContain(`${join(directory, 'web', 'GetterInRender.tsx')}:2:`);
  expect(getter).toContain('React Compiler skipped optimizing this component or hook');
});

it('leaves modules without components or hooks alone and flags what else the compiler refuses', async () => {
  const { diagnostics } = await checkReactCompiler([directory]);

  expect(diagnosticsFor(diagnostics, 'boxes.ts')).toEqual([]);
  expect(diagnosticsFor(diagnostics, 'GetterInRender.test.tsx')).toEqual([]);
  expect(diagnosticsFor(diagnostics, 'RefInRender.tsx').join('\n')).toContain(
    'React Compiler: Cannot access refs during render',
  );
  expect(diagnostics).toHaveLength(2);
});
