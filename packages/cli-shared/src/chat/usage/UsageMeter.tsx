import { Line } from '@visor/cli-shared/components/Line';
import { ProgressBar } from '@visor/cli-shared/components/ProgressBar';
import { useHex } from '@visor/cli-shared/theme/colors';

const LABEL = 16;
const GAP = 2;
const BAR = 18;

export const USAGE_WIDTH = 80;

export const BAR_AT = LABEL + GAP;

const label = (text: string) =>
  (text.length > LABEL ? `${text.slice(0, LABEL - 1)}…` : text).padEnd(LABEL);

type UsageMeterProps = { name: string; percent: number | null; color: string; note: string };

export const UsageMeter = ({ name, percent, color, note }: UsageMeterProps) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={GAP} flexShrink={0}>
      <text fg={hex.text} flexShrink={0}>
        {label(name)}
      </text>
      <ProgressBar percentage={percent} width={BAR} color={color} />
      <Line fg={hex.muted}>{note}</Line>
    </box>
  );
};
