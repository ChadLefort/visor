import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { GITHUB_CHOICES, githubRepositories } from './github-choices';
import { Segmented } from './Segmented';
import { useSettingChanges } from './setting-changes';

const RepositoryFilter: FC<SettingsGroupProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <Segmented
      label="Repositories"
      name="githubRepositories"
      setting="githubRepositories"
      options={GITHUB_CHOICES.map(([id, label]) => ({ id, label }))}
      value={value.githubRepositories ?? 'all'}
      onChange={(choice) =>
        changes.set(
          'githubRepositories',
          githubRepositories(choice),
          'change whose repositories show',
        )
      }
      disabled={disabled}
      description="Whose pull requests and runs appear on this instance. Not shared with linked instances."
    />
  );
};

export const GithubSettings: FC<SettingsGroupProps> = (props) => (
  <fieldset className="settings-section">
    <legend>GitHub</legend>
    <RepositoryFilter {...props} />
  </fieldset>
);
