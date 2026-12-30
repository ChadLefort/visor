import {
  languageSettings,
  languagesSeen,
  setLanguageSettings,
  useLanguageSettings,
} from '@visor/editor/file-editor/language-settings';
import { IndentWidthSchema, USUAL_LANGUAGES } from '@visor/shared/code/editor-settings';
import type { LanguageSetting } from '@visor/shared/code/editor-settings';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { SelectField } from '@visor/ui/controls/SelectField';
import { X } from 'lucide-react';
import type { FC } from 'react';
import { Label, TextField } from 'react-aria-components';

type Choice = 'default' | 'first' | 'second';

type ChoiceProps = {
  label: string;
  first: string;
  second: string;
  value: boolean | undefined;
  onChange: (value: boolean | undefined) => void;
};

const choiceOf = (value: boolean | undefined): Choice => {
  if (value === undefined) return 'default';

  return value ? 'first' : 'second';
};

const VALUES: Record<Choice, boolean | undefined> = {
  default: undefined,
  first: true,
  second: false,
};

const SettingChoice: FC<ChoiceProps> = ({ label, first, second, value, onChange }) => (
  <SelectField
    label={label}
    items={[
      { id: 'default', name: 'Default' },
      { id: 'first', name: first },
      { id: 'second', name: second },
    ]}
    value={choiceOf(value)}
    onChange={(choice) => onChange(VALUES[choice])}
  />
);

const change = (name: string, patch: LanguageSetting) => {
  const settings = languageSettings();

  const next = Object.entries({ ...settings[name], ...patch }).filter(
    ([, value]) => value !== undefined,
  );

  setLanguageSettings({ ...settings, [name]: Object.fromEntries(next) });
};

const remove = (name: string) =>
  setLanguageSettings(
    Object.fromEntries(Object.entries(languageSettings()).filter(([other]) => other !== name)),
  );

type RowProps = { name: string; setting: LanguageSetting };

const LanguageRow: FC<RowProps> = ({ name, setting }) => (
  <li className="settings-language">
    <strong>{name}</strong>
    <TextField
      className="field"
      value={setting.width === undefined ? '' : String(setting.width)}
      onChange={(text) => {
        const width = Number(text);

        change(name, { width: IndentWidthSchema.safeParse(width).data });
      }}
    >
      <Label>Indent width</Label>
      <Input inputMode="numeric" placeholder="Default" />
    </TextField>
    <SettingChoice
      label="Indent with"
      first="Tabs"
      second="Spaces"
      value={setting.tabs}
      onChange={(tabs) => change(name, { tabs })}
    />
    <SettingChoice
      label="Word wrap"
      first="On"
      second="Off"
      value={setting.wrap}
      onChange={(wrap) => change(name, { wrap })}
    />
    <SettingChoice
      label="Format on save"
      first="On"
      second="Off"
      value={setting.format}
      onChange={(format) => change(name, { format })}
    />
    <IconButton label={`Remove settings for ${name}`} onPress={() => remove(name)}>
      <X size={14} />
    </IconButton>
  </li>
);

const AddLanguage: FC<{ taken: readonly string[] }> = ({ taken }) => {
  const added = new Set(taken);

  const choices = [...new Set([...languagesSeen(), ...USUAL_LANGUAGES])]
    .filter((name) => !added.has(name))
    .toSorted()
    .map((name) => ({ id: name, name }));

  return (
    <SelectField
      aria-label="Add a language"
      placeholder="Add a language"
      items={choices}
      value={null}
      onChange={(name) => change(name, {})}
    />
  );
};

export const LanguageSettings: FC = () => {
  const settings = useLanguageSettings();
  const names = Object.keys(settings).toSorted();

  return (
    <div className="settings-languages" data-setting-id="editor.languages">
      <h3>Languages</h3>
      {names.length > 0 && (
        <ul className="settings-language-list">
          {names.map((name) => (
            <LanguageRow key={name} name={name} setting={settings[name] ?? {}} />
          ))}
        </ul>
      )}
      <AddLanguage taken={names} />
    </div>
  );
};
