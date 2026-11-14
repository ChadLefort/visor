import { loadConfigFile, sharedConfigShape } from '@visor/cli-shared/cli/config';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';
import { z } from 'zod';

export const defaultConfig = {
  environments: ['local'],
  process_matchers: ['vite', 'node', 'tsx', 'bun'],
  ai_usage: AI_USAGE_DEFAULTS,
};

const configSchema = z.object(sharedConfigShape(defaultConfig));

export type ClConfig = z.output<typeof configSchema>;

export const loadConfig = (): ClConfig => loadConfigFile('personal', configSchema, defaultConfig);
