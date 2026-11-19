import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { parseFrontmatter } from '@earendil-works/pi-coding-agent';
import type { ModelRef, ToolExecutionApi } from '@earendil-works/pi-durable';
import { isMissing } from '@visor/shared/fs-errors';
import type { MentionAgentDefinition } from '@visor/shared/mentions';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { AGENT_COLORS, type AgentColor } from '@visor/shared/stage-agents';
import type { SubagentFolder } from '@visor/shared/subagent-files';
import {
  modelReference,
  parseModelReference,
  THINKING_LEVELS,
  type ThinkingLevel,
} from '@visor/shared/types';
import { parseDocument } from 'yaml';

import { modelOption } from '@/server/models/agent';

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

export type AgentCatalogScope = { workspace?: string; sourceProject?: string };

const list = (value: unknown, field: string): string[] => {
  if (value === undefined || value === 'none') return [];

  const values = typeof value === 'string' ? value.split(',').map((item) => item.trim()) : value;

  if (
    !Array.isArray(values) ||
    values.some((item) => typeof item !== 'string' || !item || item.length > 200)
  )
    throw new Error(`Invalid agent ${field}.`);

  return values;
};

const text = (value: unknown, field: string): string | undefined => {
  if (value === undefined) return undefined;

  if (typeof value !== 'string' || !value.trim() || value.length > 6000)
    throw new Error(`Invalid agent ${field}.`);

  return value;
};

type AgentFields = ReturnType<typeof parseFrontmatter>['frontmatter'];

const checkEnabled = (name: string, fields: AgentFields) => {
  if (fields.enabled !== undefined && typeof fields.enabled !== 'boolean')
    throw new Error(`Invalid agent ${name} enabled flag.`);
};

const HEADER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * A Markdown definition's YAML header and body: `missing` without a header, `malformed` when its
 * YAML doesn't parse. Councils read Pi's prompts the same way subagents read their files.
 */
export const readFrontmatter = (content: string) => {
  const header = content.match(HEADER);

  if (!header) return { kind: 'missing' } as const;

  if (parseDocument(header[1]).errors.length)
    return { kind: 'malformed', yaml: header[1] } as const;

  return { kind: 'parsed', ...parseFrontmatter(content) } as const;
};

export const parseAgentDefinition = (name: string, content: string): AgentDefinition => {
  const read = readFrontmatter(content);

  if (read.kind === 'missing') throw new Error(`Agent ${name} requires YAML frontmatter.`);

  if (read.kind === 'malformed') throw new Error(`Malformed agent ${name} frontmatter.`);

  const { frontmatter: fields, body } = read;
  const description = text(fields.description, 'description') ?? name;
  const model = text(fields.model, 'model');
  const split = model?.indexOf('/') ?? -1;

  if (model && (split < 1 || split === model.length - 1))
    throw new Error(`Agent ${name} model must be provider/model-id.`);

  const thinking = THINKING_LEVELS.find((level) => level === fields.thinking);
  // Looks only: an unknown color or a long icon is ignored rather than disabling the agent.
  const color = AGENT_COLORS.find((item) => item === fields.color);

  const icon =
    typeof fields.icon === 'string' && [...fields.icon].length <= 2 ? fields.icon : undefined;

  if (fields.thinking !== undefined && thinking === undefined)
    throw new Error(`Invalid agent ${name} thinking level.`);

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

/** The most a definition file holds, and the most definitions one folder has. */
const DEFINITION_FILE_LIMIT = 64000;

export const DEFINITION_COUNT_LIMIT = 100;

/** Parsed files by path, each with the stamp of the file it was parsed from. */
export type StampCache<T> = Map<string, { stamp: string; value: T }>;

/**
 * Reads and parses a regular Markdown file, again only once it changes: the picker, @ messages and
 * every delegation list the definitions.
 */
export const readStampedFile = async <T>(
  cache: StampCache<T>,
  name: string,
  target: string,
  parse: (content: string) => T,
) => {
  const known = cache.get(target);
  const current = await lstat(target);
  const stamp = `${name}:${current.ino}:${current.size}:${current.mtimeMs}:${current.ctimeMs}`;

  if (known?.stamp === stamp) return known.value;

  const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

  try {
    const stat = await file.stat();

    if (!stat.isFile() || stat.size > DEFINITION_FILE_LIMIT)
      throw new Error(`${name}.md exceeds the regular-file limit.`);

    const value = parse(await file.readFile('utf8'));

    cache.set(target, { stamp, value });

    return value;
  } finally {
    await file.close();
  }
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
      )
        throw error;

      return undefined;
    }

    throw error;
  }

  const entries = (await readdir(root, { withFileTypes: true })).filter((entry) =>
    entry.name.endsWith('.md'),
  );

  if (entries.length > DEFINITION_COUNT_LIMIT)
    throw new Error(`Agent catalog exceeds ${DEFINITION_COUNT_LIMIT} definitions.`);

  const definitions: AgentDefinition[] = [];

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const target = await realpath(join(root, entry.name));

    if (extname(target) !== '.md')
      throw new Error(`Agent ${entry.name} must resolve to a regular Markdown definition.`);

    definitions.push(await readDefinition(entry.name.slice(0, -3), target));
  }

  return definitions;
};

/** The owner's global folders: the Agents directory setting and `agents` in Visor's profile. */
export type GlobalAgentFolders = { agentsRoot: string; profileAgents: string };

/**
 * The folders definitions come from, lowest first: a later folder's definition replaces an earlier
 * one's of the same name. Pi's comes before Visor's at each level, and global before a project's.
 */
export const agentFolders = (global: GlobalAgentFolders, project?: string): SubagentFolder[] => [
  { scope: 'global', folder: 'pi', path: global.agentsRoot },
  { scope: 'global', folder: 'visor', path: global.profileAgents },
  ...(project
    ? ([
        { scope: 'project', folder: 'pi', path: join(project, '.pi', 'agents') },
        { scope: 'project', folder: 'visor', path: join(project, '.visor', 'agents') },
      ] as const)
    : []),
];

const pathsOf = (folders: SubagentFolder[], scope: SubagentFolder['scope']) =>
  folders.flatMap((folder) => (folder.scope === scope ? [folder.path] : []));

// Later folders replace an earlier folder's definitions of the same name.
const readDirectories = async (directories: string[]) => {
  const definitions = new Map<string, AgentDefinition>();

  for (const directory of directories)
    for (const definition of (await readDirectory(directory)) ?? [])
      definitions.set(definition.name, definition);

  return [...definitions.values()];
};

export const loadAgentCatalog = async (scope: AgentCatalogScope, global: GlobalAgentFolders) => {
  const definitions = new Map<string, AgentDefinition & { source: 'global' | 'project' }>(
    (await readDirectories(pathsOf(agentFolders(global), 'global'))).map((definition) => [
      definition.name,
      { ...definition, source: 'global' as const },
    ]),
  );

  for (const project of [
    ...new Set(
      [scope.workspace, scope.sourceProject].filter((item): item is string => Boolean(item)),
    ),
  ]) {
    const local = await readDirectories(pathsOf(agentFolders(global, project), 'project'));

    if (!local.length) continue;

    for (const definition of local)
      definitions.set(definition.name, { ...definition, source: 'project' });

    break;
  }

  return { definitions: [...definitions.values()].sort((a, b) => a.name.localeCompare(b.name)) };
};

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
  )
    throw new Error(
      `Agent ${definition.name} model ${modelReference(model.provider, model.modelId)} is unavailable.`,
    );

  if (!modelOption(registered).thinkingLevels.includes(thinkingLevel))
    throw new Error(`Agent ${definition.name} model does not support thinking ${thinkingLevel}.`);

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

  if (!parsed)
    throw new Error(
      'Name the model as provider/model or provider/model:level, like anthropic/claude-opus-5-5:high.',
    );

  const registered = api.models.getModel(parsed.provider, parsed.modelId);

  const available =
    registered &&
    (await api.models.getAvailable(parsed.provider)).some((item) => item.id === parsed.modelId);

  if (!registered || !available)
    throw new Error(
      `${modelReference(parsed.provider, parsed.modelId)} isn't signed in here. Use one of the models your instructions list.`,
    );

  const levels = modelOption(registered).thinkingLevels;
  const thinkingLevel = parsed.thinkingLevel ?? chooseThinkingLevel(levels, inherited);

  if (!thinkingLevel || !levels.includes(thinkingLevel))
    throw new Error(`${registered.name} doesn't support thinking ${parsed.thinkingLevel}.`);

  return { model: { provider: parsed.provider, modelId: parsed.modelId }, thinkingLevel };
};
