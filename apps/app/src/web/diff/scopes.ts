import type { DiffScope } from '@visor/shared/types';

export const SCOPES: DiffScope[] = ['working', 'branch', 'base'];

export const DEFAULT_SCOPE: DiffScope = 'working';

// Phones show the short label so the scopes, Files and Refresh share one row.
export const SCOPE_LABELS: Record<DiffScope, { full: string; short: string }> = {
  working: { full: 'Working tree', short: 'Working' },
  branch: { full: 'Against main', short: 'Main' },
  // The branch this one builds on: its stack's parent, the part before it, or its pull request's base.
  base: { full: 'Against its base branch', short: 'Base' },
};
