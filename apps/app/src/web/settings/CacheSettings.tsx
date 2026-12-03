import {
  DEFAULT_PROMPT_CACHE,
  PROMPT_CACHE_LABELS,
  PROMPT_CACHES,
} from '@visor/shared/settings/settings';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { Label, RadioGroup, Text } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';
import { useSettingChanges } from './setting-changes';

export const CacheSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <RadioGroup
      className="field"
      name="promptCache"
      data-setting-id="promptCache"
      value={value.promptCache ?? DEFAULT_PROMPT_CACHE}
      orientation="horizontal"
      isDisabled={disabled}
      onChange={(promptCache) => {
        const picked = PROMPT_CACHES.find((cache) => cache === promptCache);

        if (picked) {
          changes.set(
            'promptCache',
            picked,
            `keep conversations cached for ${PROMPT_CACHE_LABELS[picked]}`,
          );
        }
      }}
      data-setting-field
    >
      <Label>Keep conversations cached for</Label>
      <div className="segmented">
        {PROMPT_CACHES.map((cache) => (
          <Segment key={cache} value={cache}>
            {PROMPT_CACHE_LABELS[cache]}
          </Segment>
        ))}
      </div>
      <Text slot="description">
        Replies within this time are faster and cheaper. The hour costs a little more to keep.
      </Text>
    </RadioGroup>
  );
};
