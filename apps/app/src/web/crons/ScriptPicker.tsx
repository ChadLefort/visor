import { SelectField } from '@visor/ui/controls/SelectField';
import type { FC } from 'react';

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
    <SelectField
      label="Script"
      items={[
        { id: NONE, name: 'No script' },
        ...names.map((name) => ({ id: name, name })),
        ...(missing ? [{ id: value, name: `${value} (missing)`, isDisabled: true }] : []),
      ]}
      value={value ?? NONE}
      onChange={(name) => onChange(name === NONE ? undefined : name)}
      isDisabled={isDisabled}
      description={`Runs first, from ${scripts.folder}. Its output goes before the prompt, and a run where it prints nothing is skipped.`}
    />
  );
};
