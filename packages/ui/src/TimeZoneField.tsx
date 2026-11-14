import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  ComboBox,
  Group,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  useFilter,
} from 'react-aria-components';

import { Button, Input } from './controls';

const zones = (current: string) => {
  const known = Intl.supportedValuesOf('timeZone');
  const all = known.includes(current) ? known : [current, ...known];

  return all.map((zone) => ({ id: zone, name: zone.replaceAll('_', ' ') }));
};

type TimeZoneFieldProps = {
  value: string;
  onChange: (zone: string) => void;
  isDisabled?: boolean;
};

/** An IANA time zone, found by typing any part of its name, like "Chicago". */
export const TimeZoneField: FC<TimeZoneFieldProps> = ({ value, onChange, isDisabled }) => {
  const { contains } = useFilter({ sensitivity: 'base' });

  return (
    <ComboBox
      className="field"
      defaultItems={zones(value)}
      selectedKey={value}
      onSelectionChange={(key) => {
        if (typeof key === 'string') onChange(key);
      }}
      defaultFilter={contains}
      isDisabled={isDisabled}
      menuTrigger="focus"
      data-setting-field
    >
      <Label>Time zone</Label>
      <Group className="combo-group">
        <Input noPasswordManager />
        <Button className="icon-button" aria-label="Show time zones">
          <ChevronDown size={16} />
        </Button>
      </Group>
      <Popover className="popover">
        <ListBox>
          {(zone: { id: string; name: string }) => (
            <ListBoxItem id={zone.id} textValue={zone.name}>
              {zone.name}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  );
};
