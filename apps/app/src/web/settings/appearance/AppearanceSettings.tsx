import {
  type Appearance,
  BUILT_IN_THEMES,
  DEFAULT_APPEARANCE,
  DEFAULT_THEME_ID,
  MAX_CUSTOM_THEMES,
  MAX_THEME_NAME,
  resolveTheme,
  type Theme,
} from '@visor/shared/appearance/themes';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Segment } from '@visor/ui/controls';
import { Bone } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { type FC, useEffect, useEffectEvent, useState } from 'react';
import { Label, Radio, RadioGroup, Switch } from 'react-aria-components';
import { useStore } from 'zustand';

import { preferences } from '~/web/preferences/store';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';
import {
  drawTheme,
  pickTheme,
  useAppearance,
  useSaveAppearance,
  useThemeSync,
} from '~/web/themes/apply';

import type { SettingsGroupProps } from '../draft';
import { useSettingChanges } from '../setting-changes';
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
    {themes.map((theme) => (
      <Radio key={theme.id} value={theme.id} className="theme-card">
        <ThemeSwatch theme={theme} />
        <span className="theme-card-name">{theme.name}</span>
      </Radio>
    ))}
  </RadioGroup>
);

type AppearanceSettingsProps = Pick<SettingsGroupProps, 'value' | 'disabled'> & {
  /** Whether a theme is being edited, so leaving Settings asks first. */
  onEditingChange: (editing: boolean) => void;
};

/** The model's thinking in Visor's chats; the server leaves it out of every chat while it's off. */
const ThinkingSwitch: FC<Pick<AppearanceSettingsProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <Switch
      className="switch"
      isSelected={value.showThinking === true}
      isDisabled={disabled}
      onChange={(on) => changes.set('showThinking', on || undefined, thinkingFailure(on))}
      data-setting-id="showThinking"
      data-setting-field
    >
      <span className="settings-switch-label" data-setting-label>
        <strong>Show thinking</strong>
        <span>
          Visor's chats show the model's thinking in faint text above its reply, where the provider
          sends it. On every device and linked instance.
        </span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  );
};

/** Working conversations' animated pets, which only this device turns off. */
const PetsSwitch: FC = () => {
  const on = useStore(preferences, (state) => state.pets);

  return (
    <Switch
      className="switch"
      isSelected={on}
      onChange={(pets) => preferences.setState({ pets })}
      data-setting-id="appearance.pets"
      data-setting-field
    >
      <span className="settings-switch-label" data-setting-label>
        <strong>Working pets</strong>
        <span>
          Clawd, Codex and Copilot keep a working conversation company instead of a spinner. Only on
          this device.
        </span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  );
};

/** The owner's messages on the right and replies on the left, on every device and linked instance. */
const SidesSwitch: FC = () => {
  const appearance = useAppearance();
  const save = useSaveAppearance();

  return (
    <Switch
      className="switch"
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
      data-setting-id="appearance.sides"
      data-setting-field
    >
      <span className="settings-switch-label" data-setting-label>
        <strong>Messages on opposite sides</strong>
        <span>
          Your messages sit on the right and replies on the left, like a messaging app. On every
          device and linked instance.
        </span>
      </span>
      {appearance ? (
        <span className="switch-track" aria-hidden="true" />
      ) : (
        <Bone width={36} height={20} />
      )}
    </Switch>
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
        data-setting-field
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

// Leaving mid-edit drops the draft, so its preview goes back to the saved theme.
const useEditEndsWithPage = (
  onEditingChange: (editing: boolean) => void,
  saved: Theme | undefined,
) => {
  const editorGone = useEffectEvent(() => {
    onEditingChange(false);

    if (saved) drawTheme(saved);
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

  const current = resolveTheme(appearance);

  useEditEndsWithPage(onEditingChange, draft && current);

  const stopEditing = () => {
    edit();
    drawTheme(current);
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
        value={current.id}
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
        <p>Every device on this instance goes back to One Dark if it was using it.</p>
      </ConfirmDialog>
      <CardSize />
      <PetsSwitch />
      <SidesSwitch />
      <ThinkingSwitch value={props.value} disabled={props.disabled} />
    </fieldset>
  );
};
