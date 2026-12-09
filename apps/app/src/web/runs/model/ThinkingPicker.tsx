import type { ThinkingLevel } from '@visor/shared/models/model-options';
import { Brain } from 'lucide-react';
import type { FC } from 'react';

import { thinkingColor } from '~/web/runs/statusline/color';

import { RuntimePicker } from './RuntimePicker';

type ThinkingPickerProps = {
  levels: readonly ThinkingLevel[];
  value?: ThinkingLevel;
  isDisabled: boolean;
  onChange: (level: ThinkingLevel) => void;
};

export const ThinkingPicker: FC<ThinkingPickerProps> = ({
  levels,
  value,
  isDisabled,
  onChange,
}) => (
  <RuntimePicker
    label="Thinking level"
    className="runtime-thinking"
    color={value && thinkingColor(value)}
    icon={<Brain size={17} />}
    value={value ?? ''}
    displayValue={value ?? 'unknown'}
    options={levels.map((level) => ({ id: level, label: level }))}
    isDisabled={isDisabled}
    onChange={(key) => {
      const level = levels.find((item) => item === key);

      if (level) onChange(level);
    }}
  />
);
