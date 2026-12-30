import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';

import { PressRow } from '../window/PressRow';

export type FoldProps = { open: boolean; selected: boolean; onPress: () => void };

type FoldRowProps = FoldProps & { label: string; detail?: string };

export const FoldRow = ({ label, detail = '', open, selected, onPress }: FoldRowProps) => {
  const hex = useHex();

  return (
    <PressRow selected={selected} onPress={onPress}>
      <Line fg={selected ? hex.primary : hex.secondary}>
        {label}
        <span fg={hex.muted}>{detail && `  ${detail}`}</span>
      </Line>
      <text fg={hex.muted}>{open ? '▾' : '▸'}</text>
    </PressRow>
  );
};
