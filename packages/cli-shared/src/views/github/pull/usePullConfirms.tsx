import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { githubKey } from '@visor/cli-shared/features/github/queries';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import type { Result } from '@visor/cli-shared/result';
import type { GithubPull } from '@visor/shared/github/github';
import { GITHUB_MERGE_METHOD_LABELS } from '@visor/shared/github/pull-merge';

export const usePullConfirms = ({ number, repository, base, head = '' }: GithubPull) => {
  const { github } = useApp();
  const queries = useQueryClient();
  const { toast } = useToast();

  const tell = async (done: string, work: Promise<Result>) => {
    const result = await work;

    if (!result.ok) return toast(result.error, 'error');

    toast(done);
    await queries.invalidateQueries({ queryKey: githubKey(repository) });
  };

  const approve = () =>
    showPopup(
      <Ask
        title={`Approve #${number}?`}
        body="GitHub shows your approval right away."
        yes="Approve"
        onYes={() => void tell(`Approved #${number}`, github.approve(number, repository))}
      />,
    );

  const merge = async () => {
    const found = await github.mergeMethod(repository);

    if (!found.ok) return toast(found.error, 'error');

    const method = found.data;

    showPopup(
      <Ask
        title={`Merge #${number}?`}
        body={`${GITHUB_MERGE_METHOD_LABELS[method]} into ${base}.`}
        yes="Merge"
        danger
        onYes={() =>
          void tell(`Merged #${number}`, github.merge(number, repository, { method, head }))
        }
      />,
    );
  };

  return { approve, merge };
};
