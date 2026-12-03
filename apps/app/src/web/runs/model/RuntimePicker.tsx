import { Button } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

type RuntimeOption = { id: string; label: string; description?: string; isDisabled?: boolean };

type RuntimePickerProps = {
  label: string;
  className: string;
  color?: string;
  icon: ReactNode;
  value: string;
  displayValue: string;
  options: RuntimeOption[];
  isDisabled: boolean;
  onChange: (value: string) => void;
};

type RuntimeMenuProps = Pick<
  RuntimePickerProps,
  'label' | 'options' | 'value' | 'isDisabled' | 'onChange'
>;

const RuntimeMenu = ({ label, options, value, isDisabled, onChange }: RuntimeMenuProps) => (
  <Menu
    className="runtime-menu"
    aria-label={`${label} (applies to next request)`}
    items={options}
    selectionMode="single"
    disallowEmptySelection
    selectedKeys={[value]}
    onSelectionChange={(keys) => {
      if (keys === 'all') return;

      const [key] = keys;
      const option = options.find((candidate) => candidate.id === key);

      if (!isDisabled && option && !option.isDisabled) onChange(option.id);
    }}
  >
    {(option) => (
      <MenuItem
        id={option.id}
        textValue={option.label}
        isDisabled={option.isDisabled}
        className="runtime-option"
      >
        <Text slot="label">{option.label}</Text>
        {option.description && (
          <Text slot="description" className="runtime-option-detail">
            {option.description}
          </Text>
        )}
      </MenuItem>
    )}
  </Menu>
);

export const RuntimePicker = ({
  label,
  className,
  color,
  icon,
  value,
  displayValue,
  options,
  isDisabled,
  onChange,
}: RuntimePickerProps) => {
  const [open, setOpen] = useState(false);
  const shown = options.find((option) => option.id === value)?.label || displayValue;
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open && wasOpen.current) trigger.current?.focus({ preventScroll: true });

    wasOpen.current = open;
  }, [open]);

  return (
    <div className={`runtime-segment runtime-select ${className}`} style={{ color }}>
      <div className="runtime-picker">
        <MenuTrigger isOpen={open} onOpenChange={setOpen}>
          <Button
            ref={trigger}
            className="runtime-control"
            aria-label={`${label} (applies to next request): ${shown}`}
            isDisabled={isDisabled}
          >
            {icon}
            <span>{shown}</span>
            <ChevronDown size={14} />
          </Button>
          <ResponsivePopover
            title={label}
            className="runtime-options"
            placement="top end"
            offset={7}
          >
            <RuntimeMenu
              label={label}
              options={options}
              value={value}
              isDisabled={isDisabled}
              onChange={onChange}
            />
          </ResponsivePopover>
        </MenuTrigger>
      </div>
    </div>
  );
};
