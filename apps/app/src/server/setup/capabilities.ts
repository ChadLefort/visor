import type { Extension } from '@earendil-works/pi-durable';
import type { SkillChecks } from '@visor/shared/setup/setup';
import type { Capabilities } from '@visor/shared/tools/capabilities';

import { createPromiseCache } from '~/server/cache/promises';
import type { McpServers } from '~/server/mcp/servers';
import { toolCatalog } from '~/server/runtime/tool-settings';
import type { ReadSettings } from '~/server/settings/repository';
import { readStampedSkills, skillInfo } from '~/server/skills/catalog';

export const createCapabilitiesReader = (
  {
    tools,
    readSettings,
  }: {
    tools: { extensions: readonly Extension[]; mcp: Pick<McpServers, 'info'> };
    readSettings: ReadSettings;
  },
  readBundled: (directory: string) => Promise<SkillChecks>,
) => {
  // oxlint-disable-next-line visor/comments -- the bundled check may spawn the visor CLI
  // Checking the bundled skills may start Visor's CLI, so a check holds while the skills do.
  const bundledChecks = createPromiseCache<string, SkillChecks>({ maxEntries: 4 });

  return async (): Promise<Capabilities> => {
    const { skillsRoot } = await readSettings();
    const { stamp, skills } = await readStampedSkills(skillsRoot);

    const checks = await bundledChecks.read(`${skillsRoot}\0${stamp}`, () =>
      readBundled(skillsRoot),
    );

    const bundled = new Set(checks.skills.map(({ name }) => name));

    return {
      tools: toolCatalog(tools.extensions),
      mcpServers: tools.mcp.info(),
      skills: await Promise.all(skills.map((skill) => skillInfo(skill, bundled.has(skill.name)))),
      ...(checks.skills.length > 0 ? { bundledSkills: checks.skills } : {}),
      webKeys: {
        brave: Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim()),
        firecrawl: Boolean(process.env.FIRECRAWL_API_KEY?.trim()),
      },
    };
  };
};
