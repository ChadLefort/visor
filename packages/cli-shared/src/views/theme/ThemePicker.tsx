import { TextAttributes } from '@opentui/core';
import { useApp } from '@visor/cli-shared/app/context';
import { usePane } from '@visor/cli-shared/app/pane';
import { Header } from '@visor/cli-shared/components/Header';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import { useToast } from '@visor/cli-shared/components/Toast';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { cliColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { restoreValue } from '@visor/cli-shared/utils/navigation-restore';
import { BUILT_IN_THEMES, type Theme } from '@visor/shared/appearance/themes';
import { useState } from 'react';

// A row's swatches: the colours a theme is known by, in its own readable shades.
const SWATCHES = ['primary', 'blue', 'success', 'warn', 'error', 'purple'] as const;

// The pane's rows besides the list: the title, the note, the keys, their gaps and the scroll marks.
const PICKER_CHROME = 9;

const ThemeLabel = ({ theme, chosen, lit }: { theme: Theme; chosen: boolean; lit: boolean }) => {
  const hex = useHex();

  const colors = cliColors(theme);

  return (
    <box flexDirection="row" gap={2}>
      <text attributes={TextAttributes.BOLD} fg={lit ? hex.primary : hex.secondary} width={24}>
        {theme.name}
      </text>
      <text>
        {SWATCHES.map((swatch) => (
          <span key={swatch} fg={colors[swatch]}>
            ●
          </span>
        ))}
      </text>
      <text fg={hex.muted}>{theme.scheme}</text>
      {chosen && <text fg={hex.success}>{icons.checkmark} in use</text>}
    </box>
  );
};

/**
 * Tools, Theme: the built-in and custom themes Visor has, saved to Visor like Settings, Appearance,
 * so the app and the CLI both change.
 */
export const ThemePicker = ({ onBack }: { onBack: () => void }) => {
  const hex = useHex();

  const client = useApp().appearance;
  const appearance = useThemeStore((state) => state.appearance);
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const chosen = currentTheme(appearance);
  const themes = [...BUILT_IN_THEMES, ...(appearance?.custom ?? [])];
  const visibleCount = Math.max(3, usePane().height - PICKER_CHROME);

  const choose = (id: string) => {
    const theme = themes.find((item) => item.id === id);

    if (!theme || saving || id === chosen.id) return;

    if (!client) return toast('Visor is not running, so there is no theme to change.', 'error');

    setSaving(true);
    void client
      .choose(id)
      .then(
        (saved) => {
          useThemeStore.getState().apply(saved);
          toast(`Visor wears ${theme.name}.`);
        },
        () => toast('Visor could not save the theme. Is it running?', 'error'),
      )
      .finally(() => setSaving(false));
  };

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <Header icon={icons.palette} title="Theme" />
      <text fg={hex.muted}>
        {appearance
          ? 'The theme Visor wears, here and in the app.'
          : 'Visor is not answering, so the CLI wears One Dark until it does.'}
      </text>
      {/* Starts again on the theme in use when Visor first answers or a save changes it. */}
      <SelectMenu
        key={chosen.id}
        items={themes.map((theme) => ({
          label: theme.name,
          value: theme.id,
          renderLabel: (focused) => (
            <ThemeLabel theme={theme} chosen={theme.id === chosen.id} lit={focused} />
          ),
        }))}
        initialRestore={restoreValue(chosen.id)}
        visibleCount={visibleCount}
        onBack={onBack}
        onSelect={choose}
      />
      <box flexGrow={1} />
      <KeyHint
        hints={[
          { key: 'j/k', label: 'Move' },
          { key: 'enter', label: saving ? 'Saving…' : 'Use' },
          { key: 'q', label: 'Back' },
        ]}
      />
    </box>
  );
};
