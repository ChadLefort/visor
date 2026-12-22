import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { GithubPull } from '@visor/shared/github/github';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import { issueEntry, pullEntry } from '@visor/shared/palette/palette-entries';

export const useWorkItems = () => {
  const hex = useHex();

  return {
    issueItem: (issue: JiraIssue, run: () => void): PickerItem => ({
      ...issueEntry(issue),
      group: 'Jira',
      mark: <span fg={providerColors.jira}>{icons.jira}</span>,
      run,
    }),
    pullItem: (pull: GithubPull, run: () => void): PickerItem => ({
      ...pullEntry(pull),
      group: 'GitHub',
      mark: <span fg={hex.purple}>{icons.pullRequest}</span>,
      run,
    }),
  };
};
