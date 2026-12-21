import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { requireTestHome } from '@visor/testing/isolation/isolation';

import { paneComposer } from './agent-skills';

const testHome = requireTestHome();
const roots: string[] = [];

afterEach(async () => {
  process.env.HOME = testHome;

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const place = (root: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
};

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\nDo it.\n`;

const setUp = () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-skills-'));

  roots.push(root);

  const home = join(root, 'home');
  const repo = join(root, 'repo');

  place(home, {
    '.claude/skills/review/SKILL.md': skill('review', 'Review the branch'),
    '.claude/commands/frontend/component.md': '---\ndescription: Make a component\n---\nBuild it.',
    '.pi/agent/prompts/fix.md': 'Fix the failing test\n',
    '.codex/skills/rustdoc/SKILL.md': skill('rustdoc', 'Write Rust docs'),
    '.agents/skills/pdf/SKILL.md': skill('pdf', 'Read PDFs'),
  });

  place(repo, {
    '.git/HEAD': 'ref: refs/heads/main\n',
    '.claude/skills/deploy/SKILL.md': skill('deploy', 'Deploy the app'),
    '.claude/commands/clear.md': 'Clear it the owner way\n',
    '.codex/skills/review/SKILL.md': skill('review', 'Review like the team does'),
    '.opencode/command/ship.md': '---\ndescription: Ship it\n---\nShip.',
    'app/readme.md': 'App',
  });

  return { home, cwd: join(repo, 'app') };
};

const typed = async (program: string, cwd: string) =>
  (await paneComposer(program, cwd, async () => true)).skills.map(
    ({ typed: text, description }) => `${text} ${description}`,
  );

test("each agent lists the skills and commands it would load from the pane's directory, typed its own way, past its own commands", async () => {
  const { home, cwd } = setUp();

  process.env.HOME = home;

  expect(await typed('claude', cwd)).toEqual([
    '/deploy Deploy the app',
    '/frontend:component Make a component',
    '/review Review the branch',
  ]);
  expect(await typed('pi', cwd)).toEqual(['/fix Fix the failing test', '/skill:pdf Read PDFs']);
  expect(await typed('codex', cwd)).toEqual([
    '$pdf Read PDFs',
    '$review Review like the team does',
    '$rustdoc Write Rust docs',
  ]);
  expect(await typed('opencode', cwd)).toEqual(['/ship Ship it']);
  expect(await typed('agy', cwd)).toEqual([]);
});

test('picks up added, edited and removed skills and markdown commands across cached reads', async () => {
  const { home, cwd } = setUp();
  const repo = dirname(cwd);

  process.env.HOME = home;

  expect(await typed('claude', cwd)).toEqual([
    '/deploy Deploy the app',
    '/frontend:component Make a component',
    '/review Review the branch',
  ]);

  await writeFile(
    join(home, '.claude/commands/frontend/component.md'),
    '---\ndescription: Updated component command\n---\nBuild it.',
  );
  await mkdir(join(repo, '.claude/skills/lint'), { recursive: true });
  await writeFile(join(repo, '.claude/skills/lint/SKILL.md'), skill('lint', 'Lint the repo'));
  await rm(join(repo, '.claude/skills/deploy'), { recursive: true });

  expect(await typed('claude', cwd)).toEqual([
    '/frontend:component Updated component command',
    '/lint Lint the repo',
    '/review Review the branch',
  ]);

  expect(await typed('pi', cwd)).toEqual(['/fix Fix the failing test', '/skill:pdf Read PDFs']);

  await mkdir(join(cwd, '.pi/prompts'), { recursive: true });
  await writeFile(join(cwd, '.pi/prompts/triage.md'), 'Triage incoming issues\n');
  await mkdir(join(cwd, '.pi/skills/trace'), { recursive: true });
  await writeFile(join(cwd, '.pi/skills/trace/SKILL.md'), skill('trace', 'Trace requests'));

  expect(await typed('pi', cwd)).toEqual([
    '/fix Fix the failing test',
    '/skill:pdf Read PDFs',
    '/skill:trace Trace requests',
    '/triage Triage incoming issues',
  ]);
});
