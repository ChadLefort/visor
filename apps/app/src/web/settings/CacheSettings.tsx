import {
  DEFAULT_PROMPT_CACHE,
  PROMPT_CACHE_LABELS,
  PROMPT_CACHES,
} from '@visor/shared/settings/settings';
import { Segmented } from '@visor/ui/controls/Segmented';
import type { FC } from 'react';

import type { SettingsGroupProps } from './draft';
import { useSettingChanges } from './setting-changes';

const OPTIONS = PROMPT_CACHES.map((id) => ({ id, label: PROMPT_CACHE_LABELS[id] }));

export const CacheSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <Segmented
      name="promptCache"
      data-setting-id="promptCache"
      label="Keep conversations cached for"
      description="The hour costs a little more."
      options={OPTIONS}
      value={value.promptCache ?? DEFAULT_PROMPT_CACHE}
      isDisabled={disabled}
      onChange={(picked) =>
        changes.set(
          'promptCache',
          picked,
          `keep conversations cached for ${PROMPT_CACHE_LABELS[picked]}`,
        )
      }
    />
  );
};
