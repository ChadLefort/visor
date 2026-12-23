import {
  approvePR,
  buildRepo,
  fetchActionRepos,
  fetchAllRuns,
  fetchBranchPulls,
  fetchJobLog,
  fetchMergeMethod,
  fetchMyPRs,
  fetchPRDetail,
  fetchPRDiff,
  fetchReviewRequests,
  fetchRunJobs,
  mergePR,
  openPRDiff,
} from './api';

export const githubClient = {
  repository: buildRepo,
  repositories: fetchActionRepos,
  mine: fetchMyPRs,
  reviews: fetchReviewRequests,
  runs: fetchAllRuns,
  branchPulls: fetchBranchPulls,
  pull: fetchPRDetail,
  diff: fetchPRDiff,
  jobs: fetchRunJobs,
  log: fetchJobLog,
  approve: approvePR,
  mergeMethod: fetchMergeMethod,
  merge: mergePR,
  openDiff: openPRDiff,
};

export type GithubClient = typeof githubClient;
