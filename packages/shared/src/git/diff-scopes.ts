import * as z from 'zod/mini';

import { shortCommit } from './commit-ids';

export const DIFF_SCOPES = ['working', 'branch', 'base'] as const;

export type NamedDiffScope = (typeof DIFF_SCOPES)[number];

export type DiffScope = NamedDiffScope | `commit:${string}`;

export const DEFAULT_DIFF_SCOPE: DiffScope = 'working';

export const DIFF_SCOPE_LABELS: Record<NamedDiffScope, { full: string; short: string }> = {
  working: { full: 'Working tree', short: 'Working' },
  branch: { full: 'Against main', short: 'Main' },
  base: { full: 'Against its base branch', short: 'Base' },
};

export const diffScopeLabels = (scope: DiffScope) => {
  if (isNamedScope(scope)) return DIFF_SCOPE_LABELS[scope];

  const short = shortCommit(scopeCommit(scope) ?? '');

  return { full: `Against ${short}`, short };
};

export const DIFF_SCOPE = new RegExp(`^(${DIFF_SCOPES.join('|')}|commit:[0-9a-f]{7,40})$`);

// One pattern rather than a union of the names and a commit's, since the app's first load carries it.
export const DiffScopeSchema = z.string().check(z.regex(DIFF_SCOPE));

export type WorkspaceDiff =
  | { available: false; scope: string; reason: string }
  | {
      available: true;
      scope: string;
      patch: string;
      branch: string;
      base: string;
      baseBranch?: string;
      untracked: string[];
      capturedAt: string;
    };

export const commitScope = (id: string): DiffScope => `commit:${id}`;

export const scopeCommit = (scope: DiffScope) =>
  scope.startsWith('commit:') ? scope.slice('commit:'.length) : undefined;

export const isNamedScope = (scope: DiffScope): scope is NamedDiffScope =>
  (DIFF_SCOPES as readonly string[]).includes(scope);

/** A scope DiffScopeSchema read, typed as one: its schema checks the pattern, not the type. */
export const isDiffScope = (value: string): value is DiffScope => DIFF_SCOPE.test(value);

export const scopeOptions = (scope: DiffScope): DiffScope[] =>
  isNamedScope(scope) ? [...DIFF_SCOPES] : [...DIFF_SCOPES, scope];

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
