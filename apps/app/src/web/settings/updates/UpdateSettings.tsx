import { RELEASE_CHECK } from '@visor/shared/build/new-release';
import type { FC } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';

import type { SettingsGroupProps } from '../draft';
import { turnFailure, useSettingChanges } from '../setting-changes';
import { SettingSwitch } from '../SettingSwitch';

const NewReleaseLine: FC = () => {
  const release = useDashboardPart(({ newRelease }) => newRelease).data;

  if (!release) return null;

  return (
    <p className="settings-section-description">
      {release.title}.{' '}
      {release.command && (
        <>
          Update with <code>{release.command}</code>.{' '}
        </>
      )}
      <a href={release.url} target="_blank" rel="noopener noreferrer">
        {RELEASE_CHECK.link}
      </a>
    </p>
  );
};

export const UpdateSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <fieldset className="settings-section">
      <legend>Updates</legend>
      <NewReleaseLine />
      <SettingSwitch
        label={RELEASE_CHECK.label}
        description={RELEASE_CHECK.note}
        settingId="releaseCheck"
        isSelected={value.releaseCheck !== false}
        onChange={(on) =>
          changes.set('releaseCheck', on ? undefined : false, turnFailure(on, 'new version notes'))
        }
        isDisabled={disabled}
      />
    </fieldset>
  );
};
