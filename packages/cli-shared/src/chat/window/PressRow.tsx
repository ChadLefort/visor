import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';

type PressRowProps = {
  selected: boolean;
  onPress?: () => void;
  gap?: number;
  children: React.ReactNode;
};

export const PressRow = ({ selected, onPress, gap, children }: PressRowProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      gap={gap}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={onPress && press(onPress)}
    >
      {children}
    </box>
  );
};
