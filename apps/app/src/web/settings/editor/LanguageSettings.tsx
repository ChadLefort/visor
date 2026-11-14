import {
  languageSettings,
  languagesSeen,
  setLanguageSettings,
  useLanguageSettings,
} from '@visor/editor/file-editor/language-settings';
import { isIndentWidth, type LanguageSetting } from '@visor/editor/settings/store';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { ChevronDown, X } from 'lucide-react';
import type { FC } from 'react';
import {
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  TextField,
} from 'react-aria-components';

const USUAL_LANGUAGES = ['CSS', 'Go', 'HTML', 'JSON', 'Markdown', 'Python', 'TSX', 'TypeScript'];

type Choice = 'default' | 'first' | 'second';

type ChoiceProps = {
  label: string;
  first: string;
  second: string;
  value: boolean | undefined;
  /** Which way `first` goes, which is on for most of these. */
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

const isChoice = (value: unknown): value is Choice =>
  value === 'default' || value === 'first' || value === 'second';

const SettingChoice: FC<ChoiceProps> = ({ label, first, second, value, onChange }) => (
  <Select
    className="field"
    value={choiceOf(value)}
    onChange={(key) => {
      if (isChoice(key)) onChange(VALUES[key]);
    }}
    data-setting-field
  >
    <Label>{label}</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        <ListBoxItem id="default">Default</ListBoxItem>
        <ListBoxItem id="first">{first}</ListBoxItem>
        <ListBoxItem id="second">{second}</ListBoxItem>
      </ListBox>
    </Popover>
  </Select>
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

        change(name, { width: isIndentWidth(width) ? width : undefined });
      }}
      data-setting-field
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
    .toSorted();

  return (
    <Select
      className="field"
      aria-label="Add a language"
      placeholder="Add a language"
      value={null}
      onChange={(name) => {
        if (typeof name === 'string') change(name, {});
      }}
      data-setting-field
    >
      <Button className="select-trigger">
        <SelectValue />
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
          {choices.map((name) => (
            <ListBoxItem key={name} id={name} textValue={name}>
              {name}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
};

/** How one language differs from the rest. `.editorconfig` and the file's own indents go first. */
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
