/** The default branch's usual names; a repository's own is what its remote's HEAD names. */
export const DEFAULT_BRANCHES: ReadonlySet<string> = new Set(['main', 'master']);

/** The folder in a worktree's private git folder that holds Visor's hooks, pre-push among them. */
export const PUSH_HOOKS = 'visor-hooks';
