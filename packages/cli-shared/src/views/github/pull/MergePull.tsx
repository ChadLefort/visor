import { useQuery } from '@tanstack/react-query';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { Ask } from '@visor/cli-shared/popup/Ask';
import type { GithubMergeMethod, GithubPull } from '@visor/shared/github/github';
import { GITHUB_MERGE_METHOD_LABELS } from '@visor/shared/github/pull-merge';

type MergePullProps = { pull: GithubPull; onMerge: (method: GithubMergeMethod) => void };

export const MergePull = ({ pull, onMerge }: MergePullProps) => {
  const { number, repository, base } = pull;
  const { data: method, error } = useQuery(useGithubQueries().mergeMethod(repository));

  return (
    <Ask
      title={`Merge #${number}?`}
      body={
        method
          ? `${GITHUB_MERGE_METHOD_LABELS[method]} into ${base}.`
          : (error?.message ?? 'Checking how this repository merges...')
      }
      yes="Merge"
      danger
      onYes={method && (() => onMerge(method))}
    />
  );
};
