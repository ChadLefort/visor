import type { FC } from 'react';
import { Label, Radio, RadioGroup, Text } from 'react-aria-components';

import type { SettingsGroupProps } from './draft';
import { useSettingChanges } from './setting-changes';

const LABELS = { '5m': '5 minutes', '1h': '1 hour' } as const;

// A pick of two, which saves the moment it's made, like a switch.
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
      value={value.promptCache ?? '1h'}
      orientation="horizontal"
      isDisabled={disabled}
      onChange={(promptCache) => {
        if (promptCache === '5m' || promptCache === '1h')
          changes.set(
            'promptCache',
            promptCache,
            `keep conversations cached for ${LABELS[promptCache]}`,
          );
      }}
      data-setting-field
    >
      <Label>Keep conversations cached for</Label>
      <div className="segmented">
        <Radio className="segment" value="5m">
          {LABELS['5m']}
        </Radio>
        <Radio className="segment" value="1h">
          {LABELS['1h']}
        </Radio>
      </div>
      <Text slot="description">
        Replies within this time are faster and cheaper. The hour costs a little more to keep.
      </Text>
    </RadioGroup>
  );
};
