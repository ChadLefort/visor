import { GITHUB_REPOSITORIES } from '@visor/shared/settings/settings';
import type { GithubRepositories } from '@visor/shared/settings/settings';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { Label, RadioGroup, Text } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';
import { useSettingChanges } from './setting-changes';

const REPOSITORY_LABELS: Record<GithubRepositories | 'all', string> = {
  all: 'All',
  mine: 'Only mine',
  organizations: "Only my organizations'",
};

const RepositoryFilter: FC<SettingsGroupProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <RadioGroup
      className="field"
      name="githubRepositories"
      data-setting-id="githubRepositories"
      value={value.githubRepositories ?? 'all'}
      orientation="horizontal"
      isDisabled={disabled}
      onChange={(choice) =>
        changes.set(
          'githubRepositories',
          GITHUB_REPOSITORIES.find((repositories) => repositories === choice),
          'change whose repositories show',
        )
      }
    >
      <Label>Repositories</Label>
      <div className="segmented">
        {(['all', ...GITHUB_REPOSITORIES] as const).map((id) => (
          <Segment value={id} key={id}>
            {REPOSITORY_LABELS[id]}
          </Segment>
        ))}
      </div>
      <Text slot="description">
        Whose pull requests and runs appear on this instance. Not shared with linked instances.
      </Text>
    </RadioGroup>
  );
};

export const GithubSettings: FC<SettingsGroupProps> = (props) => (
  <fieldset className="settings-section">
    <legend>GitHub</legend>
    <RepositoryFilter {...props} />
  </fieldset>
);
