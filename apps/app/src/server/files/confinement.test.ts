import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfinement } from './confinement';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const setup = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'confinement-')));
  const memory = join(root, 'memory');
  const project = join(root, 'project');

  directories.push(root);
  await Promise.all([memory, project].map((path) => mkdir(path)));

  return { root, memory, project, confinement: createConfinement(memory) };
};

test('a chat outside the sandbox reaches every path, and a read-only one writes none', async () => {
  const { root, confinement } = await setup();
  const path = join(root, 'anywhere', 'file.ts');

  expect(confinement(undefined)(path, true)).toBeUndefined();
  expect(confinement({})(path, true)).toBeUndefined();
  expect(confinement({ readOnly: [] })(path)).toBeUndefined();
  expect(confinement({ readOnly: [] })(path, true)).toBe(
    'A memory review only reads. Report what you found in your reply.',
  );
});

test('a memory review’s reach is judged where links lead', async () => {
  const { root, project, confinement } = await setup();
  const reach = confinement({ sandboxed: true, readOnly: [project] });
  const refused = 'A memory review reads only its memory and its project checkouts.';

  await symlink(root, join(project, 'out'));
  await symlink(join(root, 'planted.json'), join(project, 'dangling'));
  await symlink(project, join(root, 'link'));

  expect(reach(project)).toBeUndefined();
  expect(reach(join(root, 'link', 'notes.md'))).toBeUndefined();
  expect(reach(`${project}-sibling/file.ts`)).toBe(refused);
  expect(reach(join(project, 'out', 'secret.env'))).toBe(refused);
  expect(reach(join(project, 'dangling'))).toBe(refused);
  expect(
    confinement({ sandboxed: true, readOnly: [join(root, 'link')] })(join(project, 'a.ts')),
  ).toBeUndefined();
});

test('a memory review reads its memory and project checkouts, and writes nothing', async () => {
  const { root, memory, project, confinement } = await setup();
  const reach = confinement({ sandboxed: true, readOnly: [project] });
  const outside = 'A memory review reads only its memory and its project checkouts.';
  const readOnly = 'A memory review only reads. Report what you found in your reply.';

  expect(reach(join(memory, 'projects', 'x', 'MEMORY.md'))).toBeUndefined();
  expect(reach(join(project, 'src', 'index.ts'))).toBeUndefined();
  expect(reach(join(root, 'elsewhere.md'))).toBe(outside);
  expect(reach(join(project, 'src', 'index.ts'), true)).toBe(readOnly);
  expect(reach(join(memory, 'MEMORY.md'), true)).toBe(readOnly);
  expect(confinement({ sandboxed: true, readOnly: [] })(join(memory, 'USER.md'))).toBeUndefined();
  expect(confinement({ sandboxed: true, readOnly: [] })(join(project, 'a.ts'))).toBe(outside);
});

test('a sandboxed chat with no review to do reaches no file', async () => {
  const { project, memory, confinement } = await setup();
  const reach = confinement({ sandboxed: true });

  for (const path of [join(project, 'a.ts'), join(memory, 'MEMORY.md')]) {
    expect(reach(path)).toBe("This chat runs sandboxed, so it can't use files.");
  }
});
