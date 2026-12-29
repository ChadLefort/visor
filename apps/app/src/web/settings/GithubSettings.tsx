import type { GithubRepositories } from '@visor/shared/settings/settings';
import { Segmented } from '@visor/ui/controls/Segmented';
import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { useSettingChanges } from './setting-changes';

const REPOSITORIES: readonly { id: GithubRepositories | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'mine', label: 'Only mine' },
  { id: 'organizations', label: "Only my organizations'" },
];

const RepositoryFilter: FC<SettingsGroupProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <Segmented
      name="githubRepositories"
      data-setting-id="githubRepositories"
      label="Repositories"
      description="This instance only."
      options={REPOSITORIES}
      value={value.githubRepositories ?? 'all'}
      isDisabled={disabled}
      onChange={(choice) =>
        changes.set(
          'githubRepositories',
          choice === 'all' ? undefined : choice,
          'change whose repositories show',
        )
      }
    />
  );
};

export const GithubSettings: FC<SettingsGroupProps> = (props) => (
  <fieldset className="settings-section">
    <legend>GitHub</legend>
    <RepositoryFilter {...props} />
  </fieldset>
);
