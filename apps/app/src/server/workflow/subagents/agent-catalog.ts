import { lstat, readdir, realpath } from 'node:fs/promises';
import { extname, join } from 'node:path';

import type { parseFrontmatter } from '@earendil-works/pi-coding-agent';
import type { ModelRef, ToolExecutionApi } from '@earendil-works/pi-durable';
import { AGENT_COLORS } from '@visor/shared/agents/stage-agents';
import type { AgentColor } from '@visor/shared/agents/stage-agents';
import type { SubagentDirectory } from '@visor/shared/agents/subagent-files';
import type { MentionAgentDefinition } from '@visor/shared/composer/mentions';
import { isMissing } from '@visor/shared/fs-errors';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { modelReference, parseModelReference, THINKING_LEVELS } from '@visor/shared/types';
import type { ThinkingLevel } from '@visor/shared/types';

import { modelOption } from '~/server/models/agent';
import {
  DEFINITION_COUNT_LIMIT,
  latestByName,
  loadDefinitions,
  readFrontmatter,
  readStampedFile,
} from '~/server/workflow/definition-catalog';
import type { DefinitionScope, StampCache } from '~/server/workflow/definition-catalog';

export type AgentDefinition = {
  name: string;
  description: string;
  color?: AgentColor;
  icon?: string;
  prompt: string;
  model?: ModelRef;
  thinking?: ThinkingLevel;
  tools?: string[];
  disallowedTools: string[];
  enabled: boolean;
};

const list = (value: unknown, field: string): string[] => {
  if (value === undefined || value === 'none') return [];

  const values = typeof value === 'string' ? value.split(',').map((item) => item.trim()) : value;

  if (
    !Array.isArray(values) ||
    !values.every(
      (item): item is string => typeof item === 'string' && Boolean(item) && item.length <= 200,
    )
  ) {
    throw new Error(`Invalid agent ${field}.`);
  }

  return values;
};

const text = (value: unknown, field: string): string | undefined => {
  if (value === undefined) return undefined;

  if (typeof value !== 'string' || !value.trim() || value.length > 6000) {
    throw new Error(`Invalid agent ${field}.`);
  }

  return value;
};

type AgentFields = ReturnType<typeof parseFrontmatter>['frontmatter'];

const checkEnabled = (name: string, fields: AgentFields) => {
  if (fields.enabled !== undefined && typeof fields.enabled !== 'boolean') {
    throw new Error(`Invalid agent ${name} enabled flag.`);
  }
};

export const parseAgentDefinition = (name: string, content: string): AgentDefinition => {
  const read = readFrontmatter(content);

  if (read.kind === 'missing') throw new Error(`Agent ${name} requires YAML frontmatter.`);

  if (read.kind === 'malformed') throw new Error(`Malformed agent ${name} frontmatter.`);

  const { frontmatter: fields, body } = read;
  const description = text(fields.description, 'description') ?? name;
  const model = text(fields.model, 'model');
  const split = model?.indexOf('/') ?? -1;

  if (model && (split < 1 || split === model.length - 1)) {
    throw new Error(`Agent ${name} model must be provider/model-id.`);
  }

  const thinking = THINKING_LEVELS.find((level) => level === fields.thinking);
  // Looks only: an unknown color or a long icon is ignored rather than disabling the agent.
  const color = AGENT_COLORS.find((item) => item === fields.color);

  const icon =
    typeof fields.icon === 'string' && Array.from(fields.icon).length <= 2
      ? fields.icon
      : undefined;

  if (fields.thinking !== undefined && thinking === undefined) {
    throw new Error(`Invalid agent ${name} thinking level.`);
  }

  checkEnabled(name, fields);

  return {
    name,
    description,
    prompt: body,
    ...(model
      ? { model: { provider: model.slice(0, split), modelId: model.slice(split + 1) } }
      : {}),
    ...(thinking ? { thinking } : {}),
    ...(color ? { color } : {}),
    ...(icon?.trim() ? { icon } : {}),
    ...(fields.tools !== undefined ? { tools: list(fields.tools, 'tools') } : {}),
    disallowedTools: list(fields.disallowed_tools, 'disallowed_tools'),
    enabled: fields.enabled !== false,
  };
};

const parsedFiles: StampCache<AgentDefinition> = new Map();

const readDefinition = (name: string, target: string) =>
  readStampedFile(parsedFiles, name, target, (content) => parseAgentDefinition(name, content));

const readDirectory = async (directory: string): Promise<AgentDefinition[] | undefined> => {
  let root: string;

  try {
    root = await realpath(directory);
  } catch (error) {
    if (isMissing(error)) {
      // A dangling configured symlink is broken configuration, not an absent project catalog.
      if (
        await lstat(directory).then(
          () => true,
          () => false,
        )
      ) {
        throw error;
      }

      return undefined;
    }

    throw error;
  }

  const entries = (await readdir(root, { withFileTypes: true })).filter((entry) =>
    entry.name.endsWith('.md'),
  );

  if (entries.length > DEFINITION_COUNT_LIMIT) {
    throw new Error(`Agent catalog exceeds ${DEFINITION_COUNT_LIMIT} definitions.`);
  }

  const definitions: AgentDefinition[] = [];

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const target = await realpath(join(root, entry.name));

    if (extname(target) !== '.md') {
      throw new Error(`Agent ${entry.name} must resolve to a regular Markdown definition.`);
    }

    definitions.push(await readDefinition(entry.name.slice(0, -3), target));
  }

  return definitions;
};

export type GlobalAgentDirectories = { agentsRoot: string; profileAgents: string };

// oxlint-disable-next-line visor/comments
/**
 * The directories definitions come from, lowest first: a later directory's definition replaces an earlier
 * one's of the same name. Pi's comes before Visor's at each level, and global before a project's.
 */
export const agentDirectories = (
  global: GlobalAgentDirectories,
  project?: string,
): SubagentDirectory[] => [
  { scope: 'global', folder: 'pi', path: global.agentsRoot },
  { scope: 'global', folder: 'visor', path: global.profileAgents },
  ...(project
    ? ([
        { scope: 'project', folder: 'pi', path: join(project, '.pi', 'agents') },
        { scope: 'project', folder: 'visor', path: join(project, '.visor', 'agents') },
      ] as const)
    : []),
];

const readDirectories = async (directories: string[]) => {
  const definitions: AgentDefinition[] = [];

  for (const directory of directories) {
    definitions.push(...((await readDirectory(directory)) ?? []));
  }

  return [...latestByName(definitions).values()];
};

export const loadAgentCatalog = async (scope: DefinitionScope, global: GlobalAgentDirectories) => ({
  definitions: await loadDefinitions(
    scope,
    (project) => agentDirectories(global, project),
    async (directories, source) =>
      (await readDirectories(directories.map((directory) => directory.path))).map((definition) => ({
        ...definition,
        source,
      })),
  ),
});

export const mentionAgentDefinitions = (
  catalog: Awaited<ReturnType<typeof loadAgentCatalog>>,
): MentionAgentDefinition[] =>
  catalog.definitions
    .filter((definition) => definition.enabled)
    .map(({ name, description, source, color, icon, model, thinking }) => ({
      name,
      description,
      source,
      ...(color ? { color } : {}),
      ...(icon ? { icon } : {}),
      ...(model ? { model: modelReference(model.provider, model.modelId, thinking) } : {}),
    }));

export const resolveAgentModel = async (
  api: Pick<ToolExecutionApi, 'models'>,
  definition: AgentDefinition,
  inherited: { model?: ModelRef; thinkingLevel: ThinkingLevel },
) => {
  const model = definition.model ?? inherited.model;
  const thinkingLevel = definition.thinking ?? inherited.thinkingLevel;

  if (!model) throw new Error('No model is configured for this agent.');

  const registered = api.models.getModel(model.provider, model.modelId);

  if (
    !registered ||
    !(await api.models.getAvailable(model.provider)).some((item) => item.id === model.modelId)
  ) {
    throw new Error(
      `Agent ${definition.name} model ${modelReference(model.provider, model.modelId)} is unavailable.`,
    );
  }

  if (!modelOption(registered).thinkingLevels.includes(thinkingLevel)) {
    throw new Error(`Agent ${definition.name} model does not support thinking ${thinkingLevel}.`);
  }

  return { model, thinkingLevel };
};

/**
 * A model the owner asked for by name, as `provider/model` or `provider/model:level`. It wins over
 * an agent's own model; without a level it keeps the inherited one when the model has it.
 */
export const resolveRequestedModel = async (
  api: Pick<ToolExecutionApi, 'models'>,
  requested: string,
  inherited: ThinkingLevel,
) => {
  const parsed = parseModelReference(requested);

  if (!parsed) {
    throw new Error(
      'Name the model as provider/model or provider/model:level, like anthropic/claude-opus-5-5:high.',
    );
  }

  const registered = api.models.getModel(parsed.provider, parsed.modelId);

  const available =
    registered &&
    (await api.models.getAvailable(parsed.provider)).some((item) => item.id === parsed.modelId);

  if (!registered || !available) {
    throw new Error(
      `${modelReference(parsed.provider, parsed.modelId)} isn't signed in here. Use one of the models your instructions list.`,
    );
  }

  const levels = modelOption(registered).thinkingLevels;
  const thinkingLevel = parsed.thinkingLevel ?? chooseThinkingLevel(levels, inherited);

  if (!thinkingLevel || !levels.includes(thinkingLevel)) {
    throw new Error(`${registered.name} doesn't support thinking ${parsed.thinkingLevel}.`);
  }

  return { model: { provider: parsed.provider, modelId: parsed.modelId }, thinkingLevel };
};
