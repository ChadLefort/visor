import {
  MAX_THEME_NAME,
  PALETTE_KEYS,
  PALETTE_LABELS,
  type PaletteKey,
  SYNTAX_THEMES,
  type Theme,
} from '@visor/shared/appearance/themes';
import { Button, Input } from '@visor/ui/controls';
import { ChevronDown } from 'lucide-react';
import { type FC, useEffect } from 'react';
import {
  ColorField,
  ColorPicker,
  ColorSwatch,
  Dialog,
  DialogTrigger,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Radio,
  RadioGroup,
  Select,
  SelectValue,
  TextField,
} from 'react-aria-components';

import { drawTheme } from '@/web/themes/apply';

import { ColorChannels } from '../color/ColorChannels';

type PaletteColorProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

const PaletteColor: FC<PaletteColorProps> = ({ label, value, onChange }) => (
  <ColorPicker value={value} onChange={(next) => onChange(next.toString('hex').toLowerCase())}>
    <DialogTrigger>
      <Button className="theme-color" aria-label={`${label}: ${value}`}>
        <ColorSwatch className="theme-color-swatch" />
        <span className="theme-color-label" data-setting-label>
          {label}
        </span>
        <span className="theme-color-value">{value}</span>
      </Button>
      <Popover className="popover settings-color-popover" placement="bottom start">
        <Dialog className="settings-color-dialog" aria-label={label}>
          <ColorChannels />
          <ColorField className="field field-mono" data-setting-field>
            <Label>Hex</Label>
            <Input />
          </ColorField>
        </Dialog>
      </Popover>
    </DialogTrigger>
  </ColorPicker>
);

type ThemeFieldsProps = { draft: Theme; onChange: (draft: Theme) => void };

const ThemeFields: FC<ThemeFieldsProps> = ({ draft, onChange }) => (
  <>
    <TextField
      className="field"
      value={draft.name}
      onChange={(name) => onChange({ ...draft, name })}
      maxLength={MAX_THEME_NAME}
      data-setting-field
    >
      <Label>Name</Label>
      <Input />
    </TextField>
    {/* Hand-written rather than Segmented, which would mark it horizontal and change its markup. */}
    <RadioGroup
      className="field"
      value={draft.scheme}
      onChange={(scheme) => onChange({ ...draft, scheme: scheme === 'light' ? 'light' : 'dark' })}
      data-setting-field
    >
      <Label>Kind</Label>
      <div className="segmented">
        <Radio className="segment" value="dark">
          Dark
        </Radio>
        <Radio className="segment" value="light">
          Light
        </Radio>
      </div>
    </RadioGroup>
    <SyntaxChoice draft={draft} onChange={onChange} />
  </>
);

const SyntaxChoice: FC<ThemeFieldsProps> = ({ draft, onChange }) => (
  <Select
    className="field"
    selectedKey={draft.syntax}
    onSelectionChange={(key) => {
      const syntax = SYNTAX_THEMES.find(([id]) => id === key)?.[0];

      if (syntax) onChange({ ...draft, syntax });
    }}
    data-setting-field
  >
    <Label>Code colors</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {SYNTAX_THEMES.map(([id, label]) => (
          <ListBoxItem key={id} id={id}>
            {label}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);

type ThemeEditorProps = ThemeFieldsProps & {
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
};

// Shows the draft on the whole app as it changes, so each color is chosen where it's used.
export const ThemeEditor: FC<ThemeEditorProps> = ({
  draft,
  saving,
  onChange,
  onSave,
  onCancel,
}) => {
  useEffect(() => {
    drawTheme(draft, true);
  }, [draft]);

  const setColor = (key: PaletteKey) => (value: string) =>
    onChange({ ...draft, palette: { ...draft.palette, [key]: value } });

  return (
    <section className="settings-subsection theme-editor" aria-label="Edit theme">
      <div className="theme-editor-fields">
        <ThemeFields draft={draft} onChange={onChange} />
      </div>
      <div className="theme-colors">
        {PALETTE_KEYS.map((key) => (
          <PaletteColor
            key={key}
            label={PALETTE_LABELS[key]}
            value={draft.palette[key]}
            onChange={setColor(key)}
          />
        ))}
      </div>
      <div className="settings-actions">
        <Button
          className="button button-approve"
          isDisabled={saving || !draft.name.trim() || draft.name.length > MAX_THEME_NAME}
          onPress={onSave}
        >
          Save theme
        </Button>
        <Button className="button button-quiet" isDisabled={saving} onPress={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
};
