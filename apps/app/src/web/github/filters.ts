import { GITHUB_REPOSITORY } from '@visor/shared/github/github';
import type { GithubPull } from '@visor/shared/github/github';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { ADDRESSED_TABS } from './tabs';

const matching = (pattern: RegExp) => z.string().check(z.regex(pattern));

export const GithubSearchSchema = searchSchema({
  tab: param(z.enum(ADDRESSED_TABS)),
  show: listParam(matching(/^[a-z]{1,20}$/)),
  repo: listParam(matching(GITHUB_REPOSITORY)),
  workflow: listParam(matching(/^.{1,200}$/)),
  label: listParam(matching(/^.{1,50}$/)),
  q: param(matching(/^.{1,200}$/)),
});

export type GithubSearch = z.infer<typeof GithubSearchSchema>;

export const needsAttention = (pull: GithubPull) => pull.standing === 'attention';

export const isPullHistory = (show: string): show is 'merged' | 'closed' =>
  show === 'merged' || show === 'closed';
