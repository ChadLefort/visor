import { readFileSync } from 'node:fs';

import {
  formatSkillsForPrompt,
  loadSkillsFromDir,
  type Skill,
  stripFrontmatter,
} from '@earendil-works/pi-coding-agent';
import { defineExtension, section } from '@earendil-works/pi-durable';
import type { SkillInfo } from '@visor/shared/capabilities';
import type { SettingsValues } from '@visor/shared/settings';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';

/** The skills in the owner's skills folder, one per name, in name order. */
export const readSkills = (root: string): Skill[] => {
  const skills = new Map<string, Skill>();

  for (const skill of loadSkillsFromDir({ dir: root, source: 'user' }).skills)
    if (!skills.has(skill.name)) skills.set(skill.name, skill);

  return [...skills.values()].sort((a, b) => a.name.localeCompare(b.name));
};

/**
 * The owner's `/skill:name request` becomes the skill's full text and the request, in the block Visor
 * itself sends. It works for any skill in the folder, including ones kept out of the agent's list.
 * An unknown name is sent as typed.
 */
export const expandSkillCommand = (text: string, root: string) => {
  const match = /^\/skill:(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  const skill = match && readSkills(root).find((item) => item.name === match[1]);

  if (!skill) return text;

  const body = stripFrontmatter(readFileSync(skill.filePath, 'utf8')).trim();
  const block = `<skill name="${skill.name}" location="${skill.filePath}">\nReferences are relative to ${skill.baseDir}.\n\n${body}\n</skill>`;
  const request = match[2]?.trim();

  return request ? `${block}\n\n${request}` : block;
};

// What one more skill adds to the list, without the list's own heading.
const listedTokens = (skill: Skill) =>
  skill.disableModelInvocation
    ? 0
    : Math.ceil(
        (formatSkillsForPrompt([skill, skill], TOOL_NAMES.read).length -
          formatSkillsForPrompt([skill], TOOL_NAMES.read).length) /
          4,
      );

export const skillInfo = (skill: Skill, bundled = false): SkillInfo => ({
  name: skill.name,
  description: skill.description,
  path: skill.filePath,
  manualOnly: skill.disableModelInvocation,
  bundled,
  tokens: listedTokens(skill),
});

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
          const skills = readSkills(values.skillsRoot).filter((skill) => !off.has(skill.name));

          const reader = input.agent.tools.some((tool) => tool.name === TOOL_NAMES.read)
            ? TOOL_NAMES.read
            : TOOL_NAMES.bash;

          // Manual-only skills format to nothing, so an empty list sends no section.
          return formatSkillsForPrompt(skills, reader).trim() || undefined;
        },
        { tag: false },
      ),
    ],
  });
