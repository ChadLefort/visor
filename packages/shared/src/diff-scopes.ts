import { DIFF_SCOPE, type DiffScope, type NamedDiffScope } from './types';

export const DIFF_SCOPES: readonly NamedDiffScope[] = ['working', 'branch', 'base'];

export const commitScope = (id: string): DiffScope => `commit:${id}`;

/** The commit a scope compares against, or undefined for a named one. */
export const scopeCommit = (scope: DiffScope) =>
  scope.startsWith('commit:') ? scope.slice('commit:'.length) : undefined;

export const isNamedScope = (scope: DiffScope): scope is NamedDiffScope =>
  (DIFF_SCOPES as readonly string[]).includes(scope);

/** A scope DiffScopeSchema read, typed as one: its schema checks the pattern, not the type. */
export const isDiffScope = (value: string): value is DiffScope => DIFF_SCOPE.test(value);

/** What a comparison picker lists: the named comparisons, then the commit compared with, if one is. */
export const scopeOptions = (scope: DiffScope): DiffScope[] =>
  isNamedScope(scope) ? [...DIFF_SCOPES] : [...DIFF_SCOPES, scope];
