import { SelectMenu } from '@visor/ui/controls/SelectMenu';
import type { FC } from 'react';
import { Label, ListBoxItem, Select, Text } from 'react-aria-components';

import { useDashboardPart } from '~/web/data/dashboard';

type ScriptPickerProps = {
  value?: string;
  onChange: (script: string | undefined) => void;
  isDisabled: boolean;
};

const NONE = 'none';

export const ScriptPicker: FC<ScriptPickerProps> = ({ value, onChange, isDisabled }) => {
  const scripts = useDashboardPart((dashboard) => dashboard.scripts).data;
  const names = scripts?.names ?? [];
  const missing = value && !names.includes(value);

  if (!scripts) return null;

  if (!names.length && !value) {
    return (
      <p className="cron-script-hint">
        Put a script in <code>{scripts.folder}</code> to run it before the prompt.
      </p>
    );
  }

  return (
    <Select
      className="field"
      value={value ?? NONE}
      onChange={(key) => onChange(key === NONE || typeof key !== 'string' ? undefined : key)}
      isDisabled={isDisabled}
    >
      <Label>Script</Label>
      <SelectMenu>
        <ListBoxItem id={NONE}>No script</ListBoxItem>
        {names.map((name) => (
          <ListBoxItem key={name} id={name}>
            {name}
          </ListBoxItem>
        ))}
        {missing && (
          <ListBoxItem id={value} isDisabled>
            {value} (missing)
          </ListBoxItem>
        )}
      </SelectMenu>
      <Text slot="description">
        Runs first, from {scripts.folder}. Its output goes before the prompt, and a run where it
        prints nothing is skipped.
      </Text>
    </Select>
  );
};
