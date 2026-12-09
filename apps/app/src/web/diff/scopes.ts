import { shortCommit } from '@visor/shared/git/commit-ids';
import { isNamedScope, scopeCommit } from '@visor/shared/git/diff-scopes';
import type { DiffScope, NamedDiffScope } from '@visor/shared/git/diff-scopes';

export const DEFAULT_SCOPE: DiffScope = 'working';

const SCOPE_LABELS: Record<NamedDiffScope, { full: string; short: string }> = {
  working: { full: 'Working tree', short: 'Working' },
  branch: { full: 'Against main', short: 'Main' },
  base: { full: 'Against its base branch', short: 'Base' },
};

export const scopeLabels = (scope: DiffScope) => {
  if (isNamedScope(scope)) return SCOPE_LABELS[scope];

  const short = shortCommit(scopeCommit(scope) ?? '');

  return { full: `Against ${short}`, short };
};
