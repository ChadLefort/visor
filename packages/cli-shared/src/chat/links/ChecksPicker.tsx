import { checkColor, checkIcon } from '@visor/cli-shared/features/github/status';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { pullOf, useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { CHECK_STATE, checksByWorkflow } from '@visor/shared/ci/checks';
import type { GithubCheck } from '@visor/shared/github/github';
import { actionsRunPage } from '@visor/shared/navigation/web-shell';

import { useChat } from '../screen/store';
import { usePulls } from './useWorkState';

export const ChecksPicker = () => {
  const hex = useHex();
  const browse = useBrowse();
  const openView = useOpenView();
  const url = useChat((state) => state.target ?? '');
  const [detail] = usePulls([url]);
  const pull = pullOf(url);

  const openCheck = ({ name, runId, jobId, url: page = url }: GithubCheck) => {
    if (pull && jobId) {
      openView({ name: 'github-log-viewer', repo: pull.repository, jobId, jobName: name });
    } else browse(pull && runId ? actionsRunPage(pull.repository, runId) : page);
  };

  return (
    <Picker
      title="Checks"
      about={detail?.pull.title}
      wide
      searchable={false}
      items={checksByWorkflow(detail?.checks ?? []).flatMap(({ workflow, checks }) =>
        checks.map((check, index) => ({
          id: `${workflow} ${check.name} ${index}`,
          group: workflow,
          mark: <span fg={checkColor(hex, check.state)}>{checkIcon(check.state)}</span>,
          label: check.name,
          detail: CHECK_STATE[check.state].runLabel,
          run: () => openCheck(check),
        })),
      )}
      empty={detail ? CHECK_STATE.none.label : 'Reading the checks...'}
    />
  );
};
