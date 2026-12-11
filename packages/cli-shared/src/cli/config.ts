import { existsSync } from 'node:fs';

import { z } from 'zod';

import { AI_USAGE_DEFAULTS, aiUsageSchema } from '../features/ai-usage/config';
import type { AiUsageConfig } from '../features/ai-usage/config';
import type { WorktreeConfig } from '../features/worktrees/git';
import { fail } from './output';
import { readState, statePath, writeState } from './state';

const FILE = 'config.json';

export type CliConfig = {
  environments: string[];
  process_matchers: string[];
  worktree?: WorktreeConfig;
  ai_usage: AiUsageConfig;
};

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const configPath = (cli: string) => statePath(cli, FILE);

const regex = z.string().refine((value) => {
  try {
    new RegExp(value);

    return true;
  } catch {
    return false;
  }
}, 'Invalid regular expression');

export const sharedConfigShape = (defaults: {
  environments: string[];
  process_matchers: string[];
}) => ({
  environments: z.array(z.string()).default(defaults.environments),
  process_matchers: z.array(regex).default(defaults.process_matchers),
  worktree: z.object({ repo: z.string(), root: z.string() }).optional(),
  ai_usage: aiUsageSchema.default(AI_USAGE_DEFAULTS),
});

const ensureConfigFile = (cli: string, defaults: () => unknown) => {
  if (!existsSync(configPath(cli))) {
    writeState(cli, FILE, `${JSON.stringify(defaults(), null, 2)}\n`);
  }
};

export const loadConfigFile = <Schema extends z.ZodType>(
  cli: string,
  schema: Schema,
  defaults: z.input<Schema>,
): z.output<Schema> => {
  const text = readState(cli, FILE);
  let json: unknown = defaults;

  try {
    if (text !== null) json = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(
      `${configPath(cli)} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const parsed = schema.safeParse(json);

  if (!parsed.success) {
    throw new ConfigError(`${configPath(cli)} is invalid:\n${z.prettifyError(parsed.error)}`);
  }

  return parsed.data;
};

export const editConfig = async (cli: string, defaults: () => unknown) => {
  ensureConfigFile(cli, defaults);

  const { execa, parseCommandString } = await import('execa');
  const [editor, ...editorArgs] = parseCommandString(process.env.EDITOR || 'code');

  if (!editor) return fail('EDITOR does not contain an executable');

  const result = await execa(editor, [...editorArgs, configPath(cli)], {
    stdio: 'inherit',
    reject: false,
  });

  return result.failed ? fail(`Editor exited unsuccessfully: ${editor}`) : 0;
};

export const configErrorHint = () => 'Fix it with: visor config';
