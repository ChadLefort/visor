import { Segment } from '@visor/ui/controls';
import type { FC } from 'react';
import { Label, RadioGroup, Text } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';
import { GITHUB_CHOICES, githubRepositories } from './github-choices';
import { useSettingChanges } from './setting-changes';

// A pick of three, which saves the moment it's made, like a switch.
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
          githubRepositories(choice),
          'change whose repositories show',
        )
      }
      data-setting-field
    >
      <Label>Repositories</Label>
      <div className="segmented">
        {GITHUB_CHOICES.map(([id, text]) => (
          <Segment value={id} key={id}>
            {text}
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
