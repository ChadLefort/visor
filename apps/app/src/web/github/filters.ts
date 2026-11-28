import { GITHUB_REPOSITORY, type GithubPull, type GithubRun } from '@visor/shared/github';
import { pullStanding } from '@visor/shared/needs-you';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import type { FilterDef } from '~/web/shared/filters/filters';

import { ADDRESSED_TABS } from './tabs';

const matching = (pattern: RegExp) => z.string().check(z.regex(pattern));

export const GithubSearchSchema = searchSchema({
  tab: param(z.enum(ADDRESSED_TABS)),
  /** The chosen states; the view ignores ones its tab doesn't have. */
  show: listParam(matching(/^[a-z]{1,20}$/)),
  repo: listParam(matching(GITHUB_REPOSITORY)),
  workflow: listParam(matching(/^.{1,200}$/)),
  label: listParam(matching(/^.{1,50}$/)),
  q: param(matching(/^.{1,200}$/)),
});

export type GithubSearch = z.infer<typeof GithubSearchSchema>;

export const needsAttention = (pull: GithubPull) =>
  ['changes', 'failing'].includes(pullStanding(pull));

// Each of the owner's open pull requests is in exactly one of these, as Needs you reads them.
export const AUTHORED_FILTERS: FilterDef<GithubPull>[] = [
  {
    id: 'attention',
    label: 'Needs attention',
    test: needsAttention,
  },
  { id: 'waiting', label: 'Waiting', test: (pull) => pullStanding(pull) === 'waiting' },
  { id: 'ready', label: 'Ready', test: (pull) => pullStanding(pull) === 'ready' },
  { id: 'draft', label: 'Drafts', test: (pull) => pullStanding(pull) === 'draft' },
];

export const HISTORY_FILTERS: FilterDef<GithubPull>[] = [
  { id: 'merged', label: 'Merged', test: (pull) => pull.state === 'merged' },
  { id: 'closed', label: 'Closed', test: (pull) => pull.state === 'closed' },
];

export const isPullHistory = (show: string): show is 'merged' | 'closed' =>
  show === 'merged' || show === 'closed';

// A review request is worth opening once its checks pass and it merges cleanly.
const reviewable = (pull: GithubPull) =>
  pull.state === 'open' && pull.checks !== 'failed' && pull.mergeable !== 'conflicting';

export const REVIEW_FILTERS: FilterDef<GithubPull>[] = [
  { id: 'ready', label: 'Ready to review', test: reviewable },
  {
    id: 'attention',
    label: 'Needs work',
    test: (pull) => pull.state === 'open' && !reviewable(pull),
  },
];

export const RUN_FILTERS: FilterDef<GithubRun>[] = [
  { id: 'failed', label: 'Failed', test: (run) => run.state === 'failed' },
  { id: 'running', label: 'Running', test: (run) => run.state === 'running' },
  { id: 'passed', label: 'Passed', test: (run) => run.state === 'passed' },
];
