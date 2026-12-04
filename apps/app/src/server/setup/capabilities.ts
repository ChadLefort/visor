import type { Extension } from '@earendil-works/pi-durable';
import type { SkillChecks } from '@visor/shared/setup';
import type { Capabilities } from '@visor/shared/tools/capabilities';

import type { McpServers } from '~/server/mcp/servers';
import { runningBundle } from '~/server/runtime/app-bundle';
import type { AppBundle } from '~/server/runtime/app-bundle';
import { toolCatalog } from '~/server/runtime/tool-settings';
import type { ReadSettings } from '~/server/settings/repository';
import { readSkills, skillInfo } from '~/server/skills/catalog';

import { checkSkills } from './skills';

export const createCapabilitiesReader =
  (
    {
      tools,
      readSettings,
    }: {
      tools: { extensions: readonly Extension[]; mcp: Pick<McpServers, 'info'> };
      readSettings: ReadSettings;
    },
    bundle: AppBundle = runningBundle(),
    readBundled?: (directory: string) => Promise<SkillChecks>,
  ) =>
  async (): Promise<Capabilities> => {
    const { skillsRoot } = await readSettings();

    const bundledChecks = await (
      readBundled ? readBundled(skillsRoot) : checkSkills(skillsRoot, bundle.skills)
    ).catch(() => checkSkills(skillsRoot, bundle.skills));

    const bundled = new Set(bundledChecks.skills.map(({ name }) => name));

    return {
      tools: toolCatalog(tools.extensions),
      mcpServers: tools.mcp.info(),
      skills: readSkills(skillsRoot).map((skill) => skillInfo(skill, bundled.has(skill.name))),
      ...(bundledChecks.skills.length > 0 ? { bundledSkills: bundledChecks.skills } : {}),
      webKeys: {
        brave: Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim()),
        firecrawl: Boolean(process.env.FIRECRAWL_API_KEY?.trim()),
      },
    };
  };
