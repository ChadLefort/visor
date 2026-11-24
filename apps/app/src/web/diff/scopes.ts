import { isNamedScope, scopeCommit } from '@visor/shared/diff-scopes';
import { type DiffScope, type NamedDiffScope } from '@visor/shared/types';

export const SCOPES: NamedDiffScope[] = ['working', 'branch', 'base'];

export const DEFAULT_SCOPE: DiffScope = 'working';

// Phones show the short label so the scopes, Files and Refresh share one row.
export const SCOPE_LABELS: Record<NamedDiffScope, { full: string; short: string }> = {
  working: { full: 'Working tree', short: 'Working' },
  branch: { full: 'Against main', short: 'Main' },
  // The branch this one builds on: its stack's parent, the part before it, or its pull request's base.
  base: { full: 'Against its base branch', short: 'Base' },
};

/** A scope's labels; a commit's name it by its id as Git shortens it. */
export const scopeLabels = (scope: DiffScope) => {
  if (isNamedScope(scope)) return SCOPE_LABELS[scope];

  const short = (scopeCommit(scope) ?? '').slice(0, 7);

  return { full: `Against ${short}`, short };
};
