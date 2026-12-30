import type { ThinkingLevel } from '@visor/shared/models/model-options';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Brain, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { thinkingColor } from '~/web/runs/statusline/color';

const TITLE = 'Thinking level';

const LABEL = `${TITLE} (applies to next request)`;

type ThinkingPickerProps = {
  levels: readonly ThinkingLevel[];
  value?: ThinkingLevel;
  isDisabled: boolean;
  onChange: (level: ThinkingLevel) => void;
};

const ThinkingMenu: FC<ThinkingPickerProps> = ({ levels, value, isDisabled, onChange }) => (
  <Menu
    className="runtime-menu"
    aria-label={LABEL}
    selectionMode="single"
    disallowEmptySelection
    selectedKeys={value ? [value] : []}
    onSelectionChange={(keys) => {
      const level = levels.find((item) => keys !== 'all' && keys.has(item));

      if (!isDisabled && level) onChange(level);
    }}
  >
    {levels.map((level) => (
      <MenuItem key={level} id={level} textValue={level} className="runtime-option">
        <Text slot="label">{level}</Text>
      </MenuItem>
    ))}
  </Menu>
);

export const ThinkingPicker: FC<ThinkingPickerProps> = (props) => {
  const { value, isDisabled } = props;
  const [open, setOpen] = useState(false);
  const shown = value ?? 'unknown';
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open && wasOpen.current) trigger.current?.focus({ preventScroll: true });

    wasOpen.current = open;
  }, [open]);

  return (
    <div
      className="runtime-segment runtime-select runtime-thinking"
      style={{ color: value && thinkingColor(value) }}
    >
      <div className="runtime-picker">
        <MenuTrigger isOpen={open} onOpenChange={setOpen}>
          <Button
            ref={trigger}
            className="runtime-control"
            aria-label={`${LABEL}: ${shown}`}
            isDisabled={isDisabled}
          >
            <Brain size={17} />
            <span>{shown}</span>
            <ChevronDown size={14} />
          </Button>
          <ResponsivePopover
            title={TITLE}
            className="runtime-options"
            placement="top end"
            offset={7}
          >
            <ThinkingMenu {...props} />
          </ResponsivePopover>
        </MenuTrigger>
      </div>
    </div>
  );
};
