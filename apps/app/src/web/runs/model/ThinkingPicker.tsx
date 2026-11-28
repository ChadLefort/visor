import type { ThinkingLevel } from '@visor/shared/types';
import { Brain } from 'lucide-react';
import type { FC } from 'react';

import { thinkingColor } from '~/web/runs/statusline/color';

import { RuntimePicker } from './RuntimePicker';

type ThinkingPickerProps = {
  levels: readonly ThinkingLevel[];
  /** Left out where the level isn't known, like an agent whose transcript never says. */
  value?: ThinkingLevel;
  isDisabled: boolean;
  onChange: (level: ThinkingLevel) => void;
};

/** The statusline's thinking level, from the levels the model offers. */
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
