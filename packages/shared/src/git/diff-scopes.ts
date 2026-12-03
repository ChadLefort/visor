import { DIFF_SCOPE } from '../types';
import type { DiffScope, NamedDiffScope } from '../types';

export const DIFF_SCOPES: readonly NamedDiffScope[] = ['working', 'branch', 'base'];

export const commitScope = (id: string): DiffScope => `commit:${id}`;

export const scopeCommit = (scope: DiffScope) =>
  scope.startsWith('commit:') ? scope.slice('commit:'.length) : undefined;

export const isNamedScope = (scope: DiffScope): scope is NamedDiffScope =>
  (DIFF_SCOPES as readonly string[]).includes(scope);

/** A scope DiffScopeSchema read, typed as one: its schema checks the pattern, not the type. */
export const isDiffScope = (value: string): value is DiffScope => DIFF_SCOPE.test(value);

export const scopeOptions = (scope: DiffScope): DiffScope[] =>
  isNamedScope(scope) ? [...DIFF_SCOPES] : [...DIFF_SCOPES, scope];
