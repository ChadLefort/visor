import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import { findIcons, iconLabel } from '@visor/frame-shared/layout/editor';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { ChevronDown, CircleDashed, X } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  ButtonContext,
  ComboBox,
  Group,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Text,
} from 'react-aria-components';

import { FrameIcon } from './FrameIcon';

type IconPickerProps = {
  value: FrameIconName | undefined;
  onChange: (icon: FrameIconName | undefined) => void;
  hint?: string;
  autoFocus?: boolean;
};

export const IconPicker: FC<IconPickerProps> = ({ value, onChange, hint, autoFocus = false }) => {
  const [query, setQuery] = useState(value ? iconLabel(value) : '');
  const found = findIcons(value && query === iconLabel(value) ? '' : query);

  return (
    <ComboBox
      className="field se-icon-picker"
      items={found.map((name) => ({ id: name, label: iconLabel(name) }))}
      value={value ?? null}
      onChange={(key) => {
        const picked = found.find((name) => name === key);

        if (picked && picked !== value) onChange(picked);
      }}
      onInputChange={setQuery}
      menuTrigger="focus"
      allowsEmptyCollection
    >
      <Label className="se-label">Icon</Label>
      <Group className="field-box field-ring combo-group">
        <span className="se-icon-now" aria-hidden="true">
          {value ? <FrameIcon name={value} size={16} /> : <CircleDashed size={16} />}
        </span>
        <Input noPasswordManager placeholder="Search icons" autoFocus={autoFocus} />
        {value && (
          // Not the combo box's own button, which would open its list.
          <ButtonContext.Provider value={null}>
            <IconButton label="Remove icon" onPress={() => onChange(undefined)}>
              <X size={16} aria-hidden="true" />
            </IconButton>
          </ButtonContext.Provider>
        )}
        <Button className="icon-button" aria-label="Show icons">
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
      </Group>
      {hint && (
        <Text slot="description" className="se-note">
          {hint}
        </Text>
      )}
      <Popover className="popover se-icon-options">
        <ListBox renderEmptyState={() => <p className="se-note">No icon matches that.</p>}>
          {(icon: { id: FrameIconName; label: string }) => (
            <ListBoxItem id={icon.id} textValue={icon.label}>
              <FrameIcon name={icon.id} size={16} />
              <span className="option-label">{icon.label}</span>
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  );
};
