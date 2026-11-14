import type { AiUsageConfig, WorktreeConfig } from './common';

export type CliConfig = {
  environments: string[];
  process_matchers: string[];
  worktree?: WorktreeConfig;
  ai_usage: AiUsageConfig;
};
