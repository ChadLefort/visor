import type { FC } from 'react';
import { Label, Radio, RadioGroup, Text } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';
import { useSettingChanges } from './setting-changes';

const GITHUB_CHOICES = [
  ['all', 'All'],
  ['mine', 'Only mine'],
  ['organizations', "Only my organizations'"],
] as const;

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
          choice === 'mine' || choice === 'organizations' ? choice : undefined,
          'change whose repositories show',
        )
      }
      data-setting-field
    >
      <Label>Repositories</Label>
      <div className="segmented">
        {GITHUB_CHOICES.map(([id, text]) => (
          <Radio className="segment" value={id} key={id}>
            {text}
          </Radio>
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
