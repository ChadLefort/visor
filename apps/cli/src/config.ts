import { loadConfigFile, sharedConfigShape } from '@visor/cli-shared/cli/config';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';
import { z } from 'zod';

const defaultConfig = {
  environments: ['local'],
  process_matchers: ['vite', 'node', 'tsx', 'bun'],
  ai_usage: AI_USAGE_DEFAULTS,
};

const createConfigSchema = () => z.object(sharedConfigShape(defaultConfig));

let cachedConfigSchema: ReturnType<typeof createConfigSchema> | undefined;

const configSchema = () => (cachedConfigSchema ??= createConfigSchema());

export type ClConfig = z.output<ReturnType<typeof createConfigSchema>>;

export const loadConfig = (): ClConfig => loadConfigFile('default', configSchema(), defaultConfig);
