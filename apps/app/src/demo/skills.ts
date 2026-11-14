import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Each sample skill's description, so the owner's and the bundled copies match.
const DESCRIPTIONS: Record<string, string> = {
  accessibility: 'Audit a page for keyboard, screen reader and contrast problems.',
  'bug-hunter': 'Investigate production bugs from logs and traces.',
  'code-style': 'Apply the house naming, layout and component conventions.',
  'create-branch': 'Create a ticket-named branch from a local base.',
  'dev-cli': 'Run development, test and environment commands.',
  'find-docs': 'Look up current library documentation before using an API.',
  'gh-stack': 'Manage dependent branches and stacked pull requests.',
  'merge-conflict': 'Resolve every conflict in a rebase and continue it.',
  navigation: 'Sign in and move around the Test Chambers app in a browser.',
  'pr-babysit': 'Drive an open pull request to green checks without merging.',
  'pr-description': 'Write a concise pull request description and hand off the ticket.',
  'react-aria': 'Build accessible components with React Aria.',
  tests: 'Write or debug unit and browser tests with the project fixtures.',
  unslop: 'Rewrite a draft so it sounds natural.',
};

// Enough sample skills to fill the Settings list, one of them kept from agents by its frontmatter.
const SKILLS = Object.keys(DESCRIPTIONS).filter((name) => name !== 'gh-stack');
const MANUAL = new Set(['bug-hunter']);

// What a release build carries for setup to install; a fresh demo owner already has one of them.
const BUNDLED = [
  'gh-stack',
  'merge-conflict',
  'pr-babysit',
  'pr-description',
  'dev-cli',
  'navigation',
];

const FRESH = new Set(['pr-description', 'unslop']);

const write = async (root: string, skills: string[]) => {
  for (const name of skills) {
    const description = DESCRIPTIONS[name];

    await mkdir(join(root, name), { recursive: true });
    await writeFile(
      join(root, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n${MANUAL.has(name) ? 'disable-model-invocation: true\n' : ''}---\n\n# ${name}\n\n${description}\n`,
    );
  }
};

/** The owner's skills: the full sample, or for a fresh install, just a couple of their own. */
export const createDemoSkills = (root: string, fresh = false) =>
  write(root, fresh ? SKILLS.filter((name) => FRESH.has(name)) : SKILLS);

export const createDemoBundledSkills = (root: string) => write(root, BUNDLED);
