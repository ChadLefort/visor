import type { FrameIconName } from '@visor/shared/frame-icons';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { ChevronDown, CircleDashed, X } from 'lucide-react';
import { type FC, useState } from 'react';
import {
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
import { findIcons, iconLabel } from './icon-search';

type IconPickerProps = {
  value: FrameIconName | undefined;
  onChange: (icon: FrameIconName | undefined) => void;
  hint: string;
  autoFocus?: boolean;
};

/**
 * The frame's icons, found by typing any part of a name, like "comp" for the computer: those
 * starting with it first. Each shows drawn beside its name; Remove icon goes back to none.
 */
export const IconPicker: FC<IconPickerProps> = ({ value, onChange, hint, autoFocus = false }) => {
  const [query, setQuery] = useState(value ? iconLabel(value) : '');
  // The picked icon's own name in the box lists them all again, as nothing typed does.
  const found = findIcons(value && query === iconLabel(value) ? '' : query);

  return (
    <ComboBox
      className="field se-icon-picker"
      items={found.map((name) => ({ id: name, label: iconLabel(name) }))}
      selectedKey={value ?? null}
      onSelectionChange={(key) => {
        const picked = found.find((name) => name === key);

        if (picked && picked !== value) onChange(picked);
      }}
      onInputChange={setQuery}
      menuTrigger="focus"
      allowsEmptyCollection
    >
      <Label className="se-label">Icon</Label>
      <Group className="combo-group">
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
      <Text slot="description" className="se-note">
        {hint}
      </Text>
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
