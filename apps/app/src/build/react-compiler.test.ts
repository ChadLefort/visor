import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkReactCompiler } from './react-compiler';

// oxlint-disable-next-line visor/comments
// Fixture modules live only as text here and in a temporary directory, so neither the build nor lint
// ever reads them as product code.
const FIXTURES = {
  'LayoutCanvas.tsx': `export function LayoutCanvas({ changes }: { changes: { dragging?: boolean }[] }) {
  const onChanges = () => {
    let ended = false;
    for (const change of changes) ended ||= change.dragging === false;
    return ended;
  };
  return <div onClick={onChanges} />;
}
`,
  'views.ts': `export const mergeViews = (views: Map<string, number>, key: string) => {
  let found = views.get(key);
  found ??= 0;
  found ||= 1;
  return found;
};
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

  expect(files).toBe(4);

  const [canvas] = diagnosticsFor(diagnostics, 'LayoutCanvas.tsx');

  expect(canvas).toContain(
    'React Compiler: Logical assignment operators (||=, &&=, ??=) are not yet supported',
  );
  expect(canvas).toContain(`${join(directory, 'web', 'LayoutCanvas.tsx')}:4:`);
  expect(canvas).toContain('React Compiler skipped optimizing this component or hook');
});

it('leaves modules without components or hooks alone and flags what else the compiler refuses', async () => {
  const { diagnostics } = await checkReactCompiler([directory]);

  expect(diagnosticsFor(diagnostics, 'views.ts')).toEqual([]);
  expect(diagnosticsFor(diagnostics, 'LayoutCanvas.test.tsx')).toEqual([]);
  expect(diagnosticsFor(diagnostics, 'RefInRender.tsx').join('\n')).toContain(
    'React Compiler: Cannot access refs during render',
  );
  expect(diagnosticsFor(diagnostics, 'GetterInRender.tsx').join('\n')).toContain(
    'Handle get functions in ObjectExpression',
  );
  expect(diagnostics).toHaveLength(3);
});
