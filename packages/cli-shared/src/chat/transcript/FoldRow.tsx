import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';

export type FoldProps = { open: boolean; selected: boolean; onPress: () => void };

type FoldRowProps = FoldProps & { label: string; detail?: string };

export const FoldRow = ({ label, detail = '', open, selected, onPress }: FoldRowProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <Line fg={selected ? hex.primary : hex.secondary}>
        {label}
        <span fg={hex.muted}>{detail && `  ${detail}`}</span>
      </Line>
      <text fg={hex.muted}>{open ? '▾' : '▸'}</text>
    </box>
  );
};
