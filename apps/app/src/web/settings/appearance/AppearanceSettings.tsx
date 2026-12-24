import {
  AUTO_THEME,
  autoTheme,
  BACKGROUND_LABELS,
  backgroundOf,
  BUILT_IN_THEMES,
  DEFAULT_APPEARANCE,
  DEFAULT_THEME_ID,
  MAX_CUSTOM_THEMES,
  MAX_THEME_NAME,
} from '@visor/shared/appearance/themes';
import type { Appearance, Theme } from '@visor/shared/appearance/themes';
import { Segment } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { systemScheme } from '@visor/ui/themes/system-scheme';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useEffectEvent, useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Label,
  RadioButton,
  RadioField,
  RadioGroup,
  SwitchButton,
  SwitchField,
  Text,
} from 'react-aria-components';
import { useStore } from 'zustand';

import { preferences } from '~/web/preferences/store';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';
import {
  drawAppearance,
  pickTheme,
  useAppearance,
  useSaveAppearance,
  useTheme,
  useThemeSync,
} from '~/web/themes/apply';

import type { SettingsGroupProps } from '../draft';
import { useSettingChanges } from '../setting-changes';
import { SettingSwitch } from '../SettingSwitch';
import { thinkingFailure } from '../show-thinking';
import { ThemeEditor } from './ThemeEditor';

const ThemeSwatch: FC<{ theme: Theme }> = ({ theme: { palette } }) => (
  <span className="theme-swatch" style={{ background: palette.bg }} aria-hidden="true">
    <span className="theme-swatch-sidebar" style={{ background: palette.sidebar }} />
    <span
      className="theme-swatch-panel"
      style={{ background: palette.panel, borderColor: palette.border }}
    >
      <span className="theme-swatch-line" style={{ background: palette.text }} />
      <span
        className="theme-swatch-line theme-swatch-short"
        style={{ background: palette.muted }}
      />
      <span className="theme-swatch-dots">
        {(['accent', 'blue', 'green', 'yellow', 'red', 'purple'] as const).map((key) => (
          <span key={key} style={{ background: palette[key] }} />
        ))}
      </span>
    </span>
  </span>
);

const newId = () => `custom-${Date.now().toString(36)}`;

type ThemeGridProps = {
  themes: Theme[];
  value: string;
  isDisabled?: boolean;
  onChange: (id: string) => void;
};

export const ThemeGrid: FC<ThemeGridProps> = ({ themes, value, isDisabled, onChange }) => (
  <RadioGroup
    className="theme-grid"
    data-setting-id="appearance.theme"
    aria-label="Theme"
    value={value}
    isDisabled={isDisabled}
    onChange={onChange}
  >
    <RadioField value={AUTO_THEME}>
      <RadioButton className="theme-card">
        <span className="theme-swatch-auto">
          <ThemeSwatch theme={autoTheme('dark')} />
          <ThemeSwatch theme={autoTheme('light')} />
        </span>
        <span className="theme-card-name">
          Auto <span className="theme-card-hint">Follows system</span>
        </span>
      </RadioButton>
    </RadioField>
    {themes.map((theme) => (
      <RadioField key={theme.id} value={theme.id}>
        <RadioButton className="theme-card">
          <ThemeSwatch theme={theme} />
          <span className="theme-card-name">{theme.name}</span>
        </RadioButton>
      </RadioField>
    ))}
  </RadioGroup>
);

type AppearanceSettingsProps = Pick<SettingsGroupProps, 'value' | 'disabled'> & {
  onEditingChange: (editing: boolean) => void;
};

const ThinkingSwitch: FC<Pick<AppearanceSettingsProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <SettingSwitch
      label="Show thinking"
      description="All devices."
      settingId="showThinking"
      isSelected={value.showThinking === true}
      isDisabled={disabled}
      onChange={(on) => changes.set('showThinking', on || undefined, thinkingFailure(on))}
    />
  );
};

const PetsSwitch: FC = () => {
  const on = useStore(preferences, (state) => state.pets);

  return (
    <SettingSwitch
      label="Working pets"
      description="This device only."
      settingId="appearance.pets"
      isSelected={on}
      onChange={(pets) => preferences.setState({ pets })}
    />
  );
};

const SidesSwitch: FC = () => {
  const appearance = useAppearance();
  const save = useSaveAppearance();

  return (
    <SwitchField
      isSelected={appearance?.messageSides ?? false}
      isDisabled={!appearance || save.isPending}
      onChange={(on) =>
        mutateWithRetry(
          save.mutate,
          ({ messageSides: _was, ...saved }: Appearance): Appearance =>
            on ? { ...saved, messageSides: true } : saved,
          "Couldn't change where messages sit",
        )
      }
    >
      <SwitchButton className="switch" data-setting-id="appearance.sides">
        <span className="settings-switch-label">
          <strong>Messages on opposite sides</strong>
          <span>All devices.</span>
        </span>
        {appearance ? (
          <span className="switch-track" aria-hidden="true" />
        ) : (
          <Bone width={36} height={20} />
        )}
      </SwitchButton>
    </SwitchField>
  );
};

const CardSize: FC = () => {
  const appearance = useAppearance();
  const save = useSaveAppearance();

  return (
    <>
      <RadioGroup
        className="field"
        value={appearance?.sidebarDensity ?? 'compact'}
        data-setting-id="appearance.sidebar"
        isDisabled={!appearance || save.isPending}
        orientation="horizontal"
        onChange={(size) =>
          mutateWithRetry(
            save.mutate,
            (saved: Appearance): Appearance => ({
              ...saved,
              sidebarDensity: size === 'compact' ? 'compact' : 'comfortable',
            }),
            "Couldn't change the sidebar size",
          )
        }
      >
        <Label>Sidebar</Label>
        <div className="segmented">
          <Segment value="comfortable">Comfortable</Segment>
          <Segment value="compact">Compact</Segment>
        </div>
      </RadioGroup>
    </>
  );
};

const BackgroundChoice: FC = () => {
  const appearance = useAppearance();
  const save = useSaveAppearance();

  return (
    <RadioGroup
      className="field"
      value={backgroundOf(appearance)}
      data-setting-id="appearance.background"
      isDisabled={!appearance || save.isPending}
      orientation="horizontal"
      onChange={(chosen) =>
        mutateWithRetry(
          save.mutate,
          (saved: Appearance): Appearance => ({
            ...saved,
            background: chosen === 'plain' ? 'plain' : 'dots',
          }),
          "Couldn't change the background",
        )
      }
    >
      <Label>Background</Label>
      <div className="segmented">
        <Segment value="dots">{BACKGROUND_LABELS.dots}</Segment>
        <Segment value="plain">{BACKGROUND_LABELS.plain}</Segment>
      </div>
      <Text slot="description">Faint dots behind every page. All devices.</Text>
    </RadioGroup>
  );
};

const useEditEndsWithPage = (
  onEditingChange: (editing: boolean) => void,
  saved: Appearance | undefined,
) => {
  const editorGone = useEffectEvent(() => {
    onEditingChange(false);

    if (saved) drawAppearance(saved, systemScheme());
  });

  useEffect(() => () => editorGone(), []);
};

const useThemeSettings = ({ onEditingChange }: AppearanceSettingsProps) => {
  useThemeSync();

  const loaded = useAppearance();
  const appearance = loaded ?? DEFAULT_APPEARANCE;
  const save = useSaveAppearance();
  const [draft, setDraft] = useState<Theme>();
  const [deleting, setDeleting] = useState(false);

  const edit = (next?: Theme) => {
    setDraft(next);
    onEditingChange(Boolean(next));
  };

  const current = useTheme();

  useEditEndsWithPage(onEditingChange, draft && appearance);

  const stopEditing = () => {
    edit();
    drawAppearance(appearance, systemScheme());
  };

  const keep = (theme: Theme) =>
    save.mutate(
      (saved): Appearance => ({
        ...saved,
        theme: theme.id,
        custom: [...saved.custom.filter((item) => item.id !== theme.id), theme],
      }),
      {
        onSuccess: () => edit(),
        onError: (error) => toast.error(`Couldn't save ${theme.name}`, { error }),
      },
    );

  const remove = (id: string) =>
    save.mutate(
      (saved) => ({
        ...saved,
        theme: saved.theme === id ? DEFAULT_THEME_ID : saved.theme,
        custom: saved.custom.filter((item) => item.id !== id),
      }),
      { onSuccess: () => setDeleting(false) },
    );

  return {
    loaded,
    appearance,
    save,
    draft,
    setDraft,
    deleting,
    setDeleting,
    current,
    edit,
    stopEditing,
    keep,
    remove,
  };
};

type ThemeActionsProps = Pick<
  ReturnType<typeof useThemeSettings>,
  'loaded' | 'appearance' | 'current' | 'edit' | 'setDeleting'
>;

const ThemeActions: FC<ThemeActionsProps> = ({
  loaded,
  appearance,
  current,
  edit,
  setDeleting,
}) => (
  <div className="settings-actions">
    {!loaded && <Bone width={220} height="var(--control-height)" className="bone-box" />}
    {loaded && appearance.custom.length < MAX_CUSTOM_THEMES && (
      <Button
        className="button"
        onPress={() =>
          edit({
            ...current,
            id: newId(),
            name: `${current.name} copy`.slice(0, MAX_THEME_NAME),
            palette: { ...current.palette },
          })
        }
      >
        New theme from {current.name}
      </Button>
    )}
    {appearance.custom.some((theme) => theme.id === current.id) && (
      <>
        <Button className="button button-quiet" onPress={() => edit({ ...current })}>
          Edit
        </Button>
        <Button className="button button-quiet" onPress={() => setDeleting(true)}>
          Delete
        </Button>
      </>
    )}
  </div>
);

export const AppearanceSettings: FC<AppearanceSettingsProps> = (props) => {
  const settings = useThemeSettings(props);

  const {
    loaded,
    appearance,
    save,
    draft,
    setDraft,
    deleting,
    setDeleting,
    current,
    stopEditing,
    keep,
    remove,
  } = settings;

  return (
    <fieldset className="settings-section">
      <legend>Appearance</legend>
      <ThemeGrid
        themes={[...BUILT_IN_THEMES, ...appearance.custom]}
        value={appearance.theme}
        isDisabled={Boolean(draft) || !loaded}
        onChange={(id) => pickTheme(save, id)}
      />
      {draft ? (
        <ThemeEditor
          draft={draft}
          saving={save.isPending}
          onChange={setDraft}
          onSave={() => keep(draft)}
          onCancel={stopEditing}
        />
      ) : (
        <ThemeActions {...settings} />
      )}
      <ConfirmDialog
        isOpen={deleting}
        onOpenChange={(open) => {
          setDeleting(open);
          save.reset();
        }}
        title={`Delete “${current.name}”?`}
        confirmLabel="Delete"
        pendingLabel="Deleting..."
        pending={save.isPending}
        error={save.error}
        onConfirm={() => remove(current.id)}
      >
        <p>Every device on this instance goes back to Auto if it was using it.</p>
      </ConfirmDialog>
      <BackgroundChoice />
      <CardSize />
      <PetsSwitch />
      <SidesSwitch />
      <ThinkingSwitch value={props.value} disabled={props.disabled} />
    </fieldset>
  );
};
