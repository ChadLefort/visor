/**
 * Each view's parameters, by its name. A visor of your own adds its views by augmenting this, so
 * shared code never names them.
 */
export interface ViewParams {
  'main-menu': object;
  'section-menu': { section: string };
  'kill-processes': object;
  'port-usage': object;
  'worktree-create': { autoStartProfile?: string };
  'worktree-remove': object;
  'dev-container': object;
  proxy: object;
  'fresh-start': object;
  'ai-usage': object;
  'package-upgrade': object;
  theme: object;
  'chat-menu': object;
  chat: { key?: string; fromMenu?: true };
  'github-my-prs': object;
  'github-review-requests': object;
  'github-pr-detail': { repo: string; prNumber: number };
  'github-pr-comments': { repo: string; prNumber: number };
  'github-actions': object;
  'github-run-jobs': { repo: string; runId: number };
  'github-log-viewer': { repo: string; jobId: number; jobName: string };
}

export type ViewName = keyof ViewParams;

export type ViewOf<Name extends ViewName> = { name: Name } & ViewParams[Name];

export type View = { [Name in ViewName]: ViewOf<Name> }[ViewName];
