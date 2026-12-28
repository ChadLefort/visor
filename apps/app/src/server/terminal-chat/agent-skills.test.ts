import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { paneComposer } from './agent-skills';

const roots: string[] = [];

afterEach(async () => {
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

const typed = async (program: string, cwd: string, home: string) =>
  (await paneComposer(program, cwd, async () => true, { HOME: home })).skills.map(
    ({ typed: text, description }) => `${text} ${description}`,
  );

test("each agent lists the skills and commands it would load from the pane's directory, typed its own way, past its own commands", async () => {
  const { home, cwd } = setUp();

  expect(await typed('claude', cwd, home)).toEqual([
    '/deploy Deploy the app',
    '/frontend:component Make a component',
    '/review Review the branch',
  ]);
  expect(await typed('pi', cwd, home)).toEqual([
    '/fix Fix the failing test',
    '/skill:pdf Read PDFs',
  ]);
  expect(await typed('codex', cwd, home)).toEqual([
    '$pdf Read PDFs',
    '$review Review like the team does',
    '$rustdoc Write Rust docs',
  ]);
  expect(await typed('opencode', cwd, home)).toEqual(['/ship Ship it']);
  expect(await typed('agy', cwd, home)).toEqual([]);
});

test('picks up added, edited and removed skills and markdown commands across cached reads', async () => {
  const { home, cwd } = setUp();
  const repo = dirname(cwd);

  expect(await typed('claude', cwd, home)).toEqual([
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

  expect(await typed('claude', cwd, home)).toEqual([
    '/frontend:component Updated component command',
    '/lint Lint the repo',
    '/review Review the branch',
  ]);

  expect(await typed('pi', cwd, home)).toEqual([
    '/fix Fix the failing test',
    '/skill:pdf Read PDFs',
  ]);

  await mkdir(join(cwd, '.pi/prompts'), { recursive: true });
  await writeFile(join(cwd, '.pi/prompts/triage.md'), 'Triage incoming issues\n');
  await mkdir(join(cwd, '.pi/skills/trace'), { recursive: true });
  await writeFile(join(cwd, '.pi/skills/trace/SKILL.md'), skill('trace', 'Trace requests'));

  expect(await typed('pi', cwd, home)).toEqual([
    '/fix Fix the failing test',
    '/skill:pdf Read PDFs',
    '/skill:trace Trace requests',
    '/triage Triage incoming issues',
  ]);
});

test('one command whose frontmatter is not valid YAML leaves the rest on offer', async () => {
  const { home, cwd } = setUp();

  place(home, {
    '.claude/commands/pr.md':
      '---\nargument-hint: [pr-number] [priority]\ndescription: Review a PR\n---\nReview it.',
    '.claude/commands/audit.md': '---\ndescription: Review: the diff\n---\nReview it.',
  });

  expect(await typed('claude', cwd, home)).toEqual([
    '/audit ',
    '/deploy Deploy the app',
    '/frontend:component Make a component',
    '/pr ',
    '/review Review the branch',
  ]);
});

test('a command or commands folder that cannot be read leaves the rest on offer', async () => {
  const { home, cwd } = setUp();
  const locked = join(dirname(cwd), '.claude/commands');

  place(home, { '.claude/commands/private.md': 'Private\n' });
  await chmod(join(home, '.claude/commands/private.md'), 0o000);
  await chmod(locked, 0o000);

  try {
    expect(await typed('claude', cwd, home)).toEqual([
      '/deploy Deploy the app',
      '/frontend:component Make a component',
      '/review Review the branch',
    ]);
  } finally {
    await chmod(locked, 0o755);
  }
});
