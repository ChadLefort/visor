import { readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';

import {
  formatSkillsForPrompt,
  loadSkillsFromDir,
  stripFrontmatter,
} from '@earendil-works/pi-coding-agent';
import type { Skill } from '@earendil-works/pi-coding-agent';
import { defineExtension, section } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import type { SkillInfo } from '@visor/shared/tools/capabilities';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

export const readSkills = (root: string): Skill[] => {
  const skills = new Map<string, Skill>();

  for (const skill of loadSkillsFromDir({ dir: root, source: 'user' }).skills) {
    if (!skills.has(skill.name)) skills.set(skill.name, skill);
  }

  return [...skills.values()].sort((a, b) => a.name.localeCompare(b.name));
};

// oxlint-disable-next-line visor/comments
/**
 * The owner's `/skill:name request` becomes the skill's full text and the request, in the block Visor
 * itself sends. It works for any skill in the directory, including ones kept out of the agent's list.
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

const SLASH_ONLY = 'disable-model-invocation';
const SLASH_ONLY_LINE = /^disable-model-invocation\s*:/u;

// The file's front matter with the skills spec's own field set or taken out, and nothing else
// touched, so the file reads the same to every tool that loads it.
const withSlashOnly = (text: string, slashOnly: boolean) => {
  const header = /^---(\r?\n)([\s\S]*?)\r?\n---/u.exec(text);

  if (!header) return undefined;

  const [whole, newline = '\n', fields = ''] = header;

  const kept = fields.split(/\r?\n/u).filter((line) => !SLASH_ONLY_LINE.test(line));

  const lines = slashOnly ? [...kept, `${SLASH_ONLY}: true`] : kept;

  return `---${newline}${lines.join(newline)}${newline}---${text.slice(whole.length)}`;
};

// oxlint-disable-next-line visor/comments
/**
 * Sets whether a skill runs on its slash command only, in its own SKILL.md, where every tool that
 * reads the skills directory finds it. A save through a link writes its target.
 */
export const setSkillSlashOnly = async (root: string, name: string, slashOnly: boolean) => {
  const skill = readSkills(root).find((item) => item.name === name);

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
  if (readSkills(root).find((item) => item.name === name)?.disableModelInvocation === slashOnly) {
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
