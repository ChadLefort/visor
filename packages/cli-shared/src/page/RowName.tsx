import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';

type RowNameProps = { icon: string; color: string; label: string; rest?: string };

export const RowName = ({ icon, color, label, rest }: RowNameProps) => {
  const hex = useHex();

  return (
    <Line fg={hex.text}>
      <span fg={color}>{icon}</span>
      {`  ${label}`}
      <span fg={hex.muted}>{rest ? `  ${rest}` : ''}</span>
    </Line>
  );
};
