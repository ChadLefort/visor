import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { readAgentSkills } from './agent-skills';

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

const typed = (skills: ReturnType<typeof readAgentSkills>) =>
  skills.map(({ typed: text, description }) => `${text} ${description}`);

test("each agent lists the skills and commands it would load from the pane's directory, typed its own way, past its own commands", () => {
  const { home, cwd } = setUp();

  expect(typed(readAgentSkills('claude', cwd, home))).toEqual([
    '/deploy Deploy the app',
    '/frontend:component Make a component',
    '/review Review the branch',
  ]);
  expect(typed(readAgentSkills('pi', cwd, home))).toEqual([
    '/fix Fix the failing test',
    '/skill:pdf Read PDFs',
  ]);
  expect(typed(readAgentSkills('codex', cwd, home))).toEqual([
    '$pdf Read PDFs',
    '$review Review like the team does',
    '$rustdoc Write Rust docs',
  ]);
  expect(typed(readAgentSkills('opencode', cwd, home))).toEqual(['/ship Ship it']);
  expect(readAgentSkills('antigravity', cwd, home)).toEqual([]);
});
