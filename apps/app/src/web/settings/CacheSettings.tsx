import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { Segmented } from './Segmented';
import { useSettingChanges } from './setting-changes';

const LABELS = { '5m': '5 minutes', '1h': '1 hour' } as const;

export const CacheSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <Segmented
      label="Keep conversations cached for"
      name="promptCache"
      setting="promptCache"
      options={[
        { id: '5m', label: LABELS['5m'] },
        { id: '1h', label: LABELS['1h'] },
      ]}
      value={value.promptCache ?? '1h'}
      onChange={(promptCache) =>
        changes.set(
          'promptCache',
          promptCache,
          `keep conversations cached for ${LABELS[promptCache]}`,
        )
      }
      disabled={disabled}
      description="Replies within this time are faster and cheaper. The hour costs a little more to keep."
    />
  );
};
