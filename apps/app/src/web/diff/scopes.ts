import { isNamedScope, scopeCommit } from '@visor/shared/diff-scopes';
import { type DiffScope, type NamedDiffScope } from '@visor/shared/types';

export const DEFAULT_SCOPE: DiffScope = 'working';

export const SCOPE_LABELS: Record<NamedDiffScope, { full: string; short: string }> = {
  working: { full: 'Working tree', short: 'Working' },
  branch: { full: 'Against main', short: 'Main' },
  base: { full: 'Against its base branch', short: 'Base' },
};

export const scopeLabels = (scope: DiffScope) => {
  if (isNamedScope(scope)) return SCOPE_LABELS[scope];

  const short = (scopeCommit(scope) ?? '').slice(0, 7);

  return { full: `Against ${short}`, short };
};
