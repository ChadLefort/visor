import { readFile, writeFile } from 'node:fs/promises';

import type { Skill } from '@earendil-works/pi-coding-agent';
import { defineExtension, section } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { withSlashOnly } from '@visor/shared/skills/managed-skills';
import { parseSkillCommand, skillBlock } from '@visor/shared/skills/skill-block';
import type { SkillInfo } from '@visor/shared/tools/capabilities';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { tokensFor } from '~/server/models/tokens';
import { givenSkillsRoots } from '~/server/runtime/vm-folder';

import { createStampedScanCache } from './stamped-scan';

const scanSkills = async (root: string): Promise<Skill[]> => {
  const { loadSkillsFromDir } = await import('@earendil-works/pi-coding-agent');
  const skills = new Map<string, Skill>();

  for (const skill of loadSkillsFromDir({ dir: root, source: 'user' }).skills) {
    if (!skills.has(skill.name)) skills.set(skill.name, skill);
  }

  return [...skills.values()];
};

const scans = createStampedScanCache<Skill[]>();

const readRoot = (root: string) =>
  scans.read(root, root, async () => {
    const found = await scanSkills(root);

    return { value: found, files: found.map(({ filePath }) => filePath) };
  });

export const readStampedSkills = async (root: string, given = givenSkillsRoots()) => {
  const read = await Promise.all([root, ...given].map(readRoot));
  const skills = new Map<string, Skill>();

  for (const skill of read.flatMap(({ value }) => value)) {
    if (!skills.has(skill.name)) skills.set(skill.name, skill);
  }

  return {
    stamp: read.map(({ stamp }) => stamp).join('|'),
    skills: [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
};

export const readSkills = async (root: string, given?: string[]): Promise<Skill[]> =>
  (await readStampedSkills(root, given)).skills;

export const expandSkillCommand = async (text: string, root: string) => {
  const command = parseSkillCommand(text);

  if (!command) return text;

  const skill = (await readSkills(root)).find((item) => item.name === command.name);

  if (!skill) return text;

  const [{ stripFrontmatter }, body] = await Promise.all([
    import('@earendil-works/pi-coding-agent'),
    readFile(skill.filePath, 'utf8'),
  ]);

  return skillBlock(skill, stripFrontmatter(body).trim(), command.request);
};

const listedTokens = async (skill: Skill) => {
  if (skill.disableModelInvocation) return 0;

  const { formatSkillsForPrompt } = await import('@earendil-works/pi-coding-agent');

  return tokensFor(
    formatSkillsForPrompt([skill, skill], TOOL_NAMES.read).length -
      formatSkillsForPrompt([skill], TOOL_NAMES.read).length,
  );
};

export const skillInfo = async (skill: Skill, bundled = false): Promise<SkillInfo> => ({
  name: skill.name,
  description: skill.description,
  path: skill.filePath,
  manualOnly: skill.disableModelInvocation,
  bundled,
  tokens: await listedTokens(skill),
});

const SLASH_ONLY = 'disable-model-invocation';

export const setSkillSlashOnly = async (root: string, name: string, slashOnly: boolean) => {
  const skill = (await readSkills(root)).find((item) => item.name === name);

  if (!skill) throw new RequestError('not-found', `No skill is named ${name}.`);

  const before = await readFile(skill.filePath, 'utf8');
  const next = withSlashOnly(before, slashOnly);

  if (next === undefined) {
    throw new RequestError('invalid-request', `${skill.filePath} has no front matter to change.`);
  }

  await writeFile(skill.filePath, next).catch((error: unknown) => {
    throw new RequestError('invalid-request', `Visor can't write ${skill.filePath}.`, {
      cause: error,
    });
  });

  // Read back the way agents' lists are. A file the change didn't take in goes back as it was.
  if (
    (await readSkills(root)).find((item) => item.name === name)?.disableModelInvocation ===
    slashOnly
  ) {
    return;
  }

  await writeFile(skill.filePath, before);

  throw new RequestError(
    'invalid-request',
    `${skill.filePath} sets ${SLASH_ONLY} in a way Visor can't change. Edit the file instead.`,
  );
};

// Rendered each turn, so turning a skill on or off in Settings applies to the next reply.
export const createSkillsExtension = (settings: () => Promise<SettingsValues>) =>
  defineExtension({
    name: 'durable.skills',
    sections: [
      section(
        'skills',
        async (input) => {
          const values = await settings();
          const off = new Set(values.disabledSkills ?? []);

          const skills = (await readSkills(values.skillsRoot)).filter(
            (skill) => !off.has(skill.name),
          );

          const reader = input.agent.tools.some((tool) => tool.name === TOOL_NAMES.read)
            ? TOOL_NAMES.read
            : TOOL_NAMES.bash;

          const { formatSkillsForPrompt } = await import('@earendil-works/pi-coding-agent');

          // Manual-only skills format to nothing, so an empty list sends no section.
          return formatSkillsForPrompt(skills, reader).trim() || undefined;
        },
        { tag: false },
      ),
    ],
  });
