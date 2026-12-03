import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { lintCodeText } from './lint';

const directories: string[] = [];

const project = async (files: Record<string, string> = {}) => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-lint-'));

  directories.push(directory);
  await mkdir(join(directory, 'src/deep'), { recursive: true });

  for (const [name, text] of Object.entries(files)) await writeFile(join(directory, name), text);

  return directory;
};

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const BUNFIG = '[lint.rules]\nno-debugger = "error"\nno-var = "warn"\n';
const MESSY = 'debugger;\nconst é = "€"; var other = é;\nexport { other };\n';

const rules = async (directory: string, path = 'src/deep/a.js', text = MESSY) =>
  (await lintCodeText(directory, path, text))?.map(({ code }) => code);

test('a project with no lint settings stays unmarked, as format on save leaves it alone', async () => {
  expect(await lintCodeText(await project(), 'src/deep/a.js', MESSY)).toEqual([]);
});

test('bunfig.toml’s settings mark what they find, with the rule and the place', async () => {
  const directory = await project({ 'bunfig.toml': BUNFIG });
  const problems = await lintCodeText(directory, 'src/deep/a.js', MESSY);

  expect(problems).toContainEqual({
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 9 } },
    severity: 1,
    code: 'no-debugger',
    message: "Unexpected 'debugger' statement.",
  });

  expect(problems?.find(({ code }) => code === 'no-var')?.severity).toBe(2);
});

test('it reads the text it’s given, not what’s saved', async () => {
  const directory = await project({ 'bunfig.toml': BUNFIG });

  await writeFile(join(directory, 'src/deep/a.js'), 'export const a = 1;\n');
  expect(await rules(directory)).toContain('no-debugger');
});

test('an oxlint config is read too, and places stay in characters, not bytes', async () => {
  const directory = await project({ '.oxlintrc.json': '{"rules":{"no-var":"error"}}' });
  const problems = await lintCodeText(directory, 'src/deep/a.js', MESSY);

  // After `é` and `€`, which are five bytes, three more than the characters they are.
  expect(problems?.find(({ code }) => code === 'no-var')?.range.start).toEqual({
    line: 1,
    character: 15,
  });
});

test('an ESLint config counts as settings, in both forms', async () => {
  const flat = await project({
    'eslint.config.js': 'export default [{ rules: { "no-debugger": "error" } }];\n',
  });

  const legacy = await project({
    '.eslintrc.json':
      '{"parserOptions":{"ecmaVersion":2022,"sourceType":"module"},"rules":{"no-debugger":"error"}}',
  });

  expect(await rules(flat)).toEqual(['no-debugger']);
  expect(await rules(legacy)).toEqual(['no-debugger']);
});

test('Biome’s config isn’t something it reads, so it’s no reason to lint', async () => {
  const directory = await project({ 'biome.json': '{"linter":{"enabled":true}}' });

  expect(await rules(directory)).toEqual([]);
});

test('a project’s own lint script doesn’t take over', async () => {
  const directory = await project({
    'bunfig.toml': BUNFIG,
    'package.json': '{"name":"x","scripts":{"lint":"echo took over"}}',
  });

  expect(await rules(directory)).toContain('no-debugger');
});

test('a config is code, and only gets what it needs from the environment', async () => {
  process.env.SECRET_TOKEN = 'do-not-share';

  const seen = join(tmpdir(), `pi-lint-seen-${Date.now()}`);

  const directory = await project({
    'eslint.config.js': `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(seen)}, String(process.env.SECRET_TOKEN));
export default [{ rules: { 'no-debugger': 'error' } }];
`,
  });

  try {
    await rules(directory);
    expect(await Bun.file(seen).text()).toBe('undefined');
  } finally {
    delete process.env.SECRET_TOKEN;
    await rm(seen, { force: true });
  }
});

test('code that doesn’t parse yet says nothing, so what’s marked can stay', async () => {
  const directory = await project({ 'bunfig.toml': BUNFIG });

  expect(await lintCodeText(directory, 'src/deep/a.js', 'const = {\n')).toBeNull();
});

test('whatever goes wrong just shows no results', async () => {
  const broken = await project({ '.eslintrc.json': '{not json' });

  expect(await rules(broken)).toEqual([]);

  const stuck = await project({
    'eslint.config.js':
      'await new Promise(() => setInterval(() => {}, 1000));\nexport default [];\n',
  });

  // A time limit that didn't hold would leave this waiting until the test itself timed out.
  expect(await lintCodeText(stuck, 'src/deep/a.js', MESSY, 300)).toEqual([]);
});

test('only JavaScript and TypeScript, and an ignored file has nothing to say', async () => {
  const directory = await project({
    'bunfig.toml': `${BUNFIG}\n[lint]\nignorePatterns = ["src/deep/skip.js"]\n`,
  });

  expect(await rules(directory, 'src/deep/a.rs')).toEqual([]);
  expect(await rules(directory, 'src/deep/skip.js')).toEqual([]);
  expect(await rules(directory, 'src/deep/a.ts')).toContain('no-debugger');
  expect(await rules(directory, 'src/deep/-a.tsx', 'debugger;\nexport {};\n')).toContain(
    'no-debugger',
  );
});
