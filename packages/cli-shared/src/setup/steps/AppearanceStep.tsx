import { Line } from '@visor/cli-shared/components/Line';
import { usePage } from '@visor/cli-shared/page/store';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { Swatches } from '@visor/cli-shared/theme/ThemeList';
import { useThemeChoices } from '@visor/cli-shared/theme/useThemeChoices';
import type { Theme } from '@visor/shared/appearance/themes';
import { ONWARD_COPY } from '@visor/shared/setup/steps';
import { useEffect, useEffectEvent } from 'react';

import type { StepProps } from '../flow/useSetupFlow';
import { StepPage } from '../frame/StepPage';

const ThemeName = ({ theme, label }: { theme: Theme; label: string }) => (
  <Line fg={useHex().text}>
    <Swatches theme={theme} />
    {`  ${label}`}
  </Line>
);

const ThemeEnd = ({ detail, current }: { detail: string; current: boolean }) => {
  const hex = useHex();

  return (
    <text fg={hex.muted}>
      {detail}
      <span fg={hex.primary}>{current ? `  ${icons.checkmark}` : '   '}</span>
    </text>
  );
};

export const AppearanceStep = ({ flow }: StepProps) => {
  const { choices, chosen, choose, preview } = useThemeChoices();
  const reached = usePage((state) => state.picks[flow.step.id]) ?? chosen;
  const show = useEffectEvent((id: string) => preview(id));

  useEffect(() => show(reached), [reached]);

  return (
    <StepPage
      flow={flow}
      start={chosen}
      rows={choices.map(({ id, label, theme, detail, current }) => ({
        id,
        does: 'Use and continue',
        start: <ThemeName theme={theme} label={label} />,
        end: <ThemeEnd detail={detail} current={current} />,
        press: () => void choose(id),
        run: () => void choose(id).then(flow.next),
      }))}
      onward={[
        {
          label: ONWARD_COPY.next,
          rest: `with ${choices.find(({ current }) => current)?.label ?? ''}`,
          run: flow.next,
        },
      ]}
    />
  );
};
