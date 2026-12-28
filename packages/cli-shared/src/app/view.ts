import type { AgentSettings } from '@visor/shared/models/model-options';

export type ChatAbout = {
  agent?: AgentSettings;
  place?: { path: string; label: string };
  pull?: string;
  ticket?: { key: string; summary?: string };
  text?: string;
};

export const ADDRESSES = 'addresses';

/**
 * Each view's parameters, by its name. A visor of your own adds its views by augmenting this, so
 * shared code never names them.
 */
export interface ViewParams {
  'main-menu': object;
  'section-menu': { section: string };
  worktrees: { at?: string; create?: { autoStartProfile?: string } };
  tools: { open?: 'upgrade' };
  'ai-usage': object;
  'chat-menu': object;
  chat: { key?: string; fromMenu?: true; about?: ChatAbout };
  github: object;
  'github-pr-detail': { repo: string; prNumber: number };
  'github-log-viewer': { repo: string; jobId: number; jobName: string };
}

export type ViewName = keyof ViewParams;

export type ViewOf<Name extends ViewName> = { name: Name } & ViewParams[Name];

export type View = { [Name in ViewName]: ViewOf<Name> }[ViewName];
