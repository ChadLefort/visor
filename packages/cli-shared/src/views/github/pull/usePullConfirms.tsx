import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { toast } from '@visor/cli-shared/components/Toast';
import { githubKey } from '@visor/cli-shared/features/github/queries';
import { Ask } from '@visor/cli-shared/popup/Ask';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import type { Result } from '@visor/cli-shared/result';
import type { GithubPull } from '@visor/shared/github/github';

import { MergePull } from './MergePull';

export const usePullConfirms = (pull: GithubPull) => {
  const { number, repository, head = '' } = pull;
  const { github } = useApp();
  const queries = useQueryClient();

  const tell = async (doing: string, done: string, work: Promise<Result>) => {
    toast(`${doing}...`, 'info');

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
        onYes={() =>
          void tell(
            `Approving #${number}`,
            `Approved #${number}`,
            github.approve(number, repository),
          )
        }
      />,
    );

  const merge = () =>
    showPopup(
      <MergePull
        pull={pull}
        onMerge={(method) =>
          void tell(
            `Merging #${number}`,
            `Merged #${number}`,
            github.merge(number, repository, { method, head }),
          )
        }
      />,
    );

  return { approve, merge };
};
