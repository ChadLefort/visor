import { Picker } from '@visor/cli-shared/popup/Picker';
import type { Theme } from '@visor/shared/appearance/themes';

import { cliColors } from './colors';
import { useThemeChoices } from './useThemeChoices';

const SWATCHES = ['primary', 'blue', 'success', 'warn', 'error', 'purple'] as const;

export const Swatches = ({ theme }: { theme: Theme }) => {
  const colors = cliColors(theme);

  return SWATCHES.map((swatch) => (
    <span key={swatch} fg={colors[swatch]}>
      ●
    </span>
  ));
};

export const ThemeList = () => {
  const { choices, chosen, answering, choose, preview } = useThemeChoices();

  return (
    <Picker
      title="Theme"
      about={answering ? 'Changes the app too' : 'Visor is not answering, so none can be saved'}
      items={choices.map(({ theme, ...choice }) => ({
        ...choice,
        mark: <Swatches theme={theme} />,
        run: () => void choose(choice.id),
      }))}
      initial={chosen}
      empty=""
      onReach={({ id }) => preview(id)}
    />
  );
};
