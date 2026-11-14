import { existsSync } from 'node:fs';

import { execa, parseCommandString } from 'execa';
import { z } from 'zod';

import { AI_USAGE_DEFAULTS, aiUsageSchema } from '../features/ai-usage/config';
import { fail } from './output';
import { readState, statePath, writeState } from './state';

const FILE = 'config.json';

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const configPath = (cli: string) => statePath(cli, FILE);

const regex = z.string().refine((value) => {
  try {
    new RegExp(value);

    return true;
  } catch {
    // Invalid patterns are reported by the configuration schema.

    return false;
  }
}, 'Invalid regular expression');

/** The settings every visor has, around each one's own defaults. */
export const sharedConfigShape = (defaults: {
  environments: string[];
  process_matchers: string[];
}) => ({
  environments: z.array(z.string()).default(defaults.environments),
  process_matchers: z.array(regex).default(defaults.process_matchers),
  worktree: z.object({ repo: z.string(), root: z.string() }).optional(),
  ai_usage: aiUsageSchema.default(AI_USAGE_DEFAULTS),
});

// Without a file the build's config is its defaults, which become the first file.
const ensureConfigFile = (cli: string, defaults: () => unknown) => {
  if (!existsSync(configPath(cli)))
    writeState(cli, FILE, `${JSON.stringify(defaults(), null, 2)}\n`);
};

/** Reads `~/.config/<cli>/config.json`, or the defaults without one. A broken file stops the CLI with the reason. */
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
      `${configPath(cli)} is not valid JSON: ${error instanceof Error ? error.message : error}`,
    );
  }

  const parsed = schema.safeParse(json);

  if (!parsed.success)
    throw new ConfigError(`${configPath(cli)} is invalid:\n${z.prettifyError(parsed.error)}`);

  return parsed.data;
};

/** Opens the config in $EDITOR without validating it, so a broken file can be fixed. */
export const editConfig = async (cli: string, defaults: () => unknown) => {
  ensureConfigFile(cli, defaults);

  const [editor, ...editorArgs] = parseCommandString(process.env.EDITOR || 'code');

  if (!editor) return fail('EDITOR does not contain an executable');

  const result = await execa(editor, [...editorArgs, configPath(cli)], {
    stdio: 'inherit',
    reject: false,
  });

  return result.failed ? fail(`Editor exited unsuccessfully: ${editor}`) : 0;
};

export const configErrorHint = () => 'Fix it with: visor config';
