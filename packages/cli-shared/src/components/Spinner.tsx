import { useHex } from '@visor/cli-shared/theme/colors';

import { spinnerAt, useFrame } from './frames';

const PULSE_STEPS = 15;

type SpinnerProps = {
  label: string;
};

const pulseAt = (tick: number) => {
  const step = Math.abs((tick % (PULSE_STEPS * 2)) - PULSE_STEPS);
  const t = step / PULSE_STEPS;
  const eased = t * (2 - t);

  return 0.4 + 0.6 * eased;
};

export const Spinner = ({ label }: SpinnerProps) => {
  const hex = useHex();

  const frame = useFrame();

  return (
    <box opacity={pulseAt(frame)}>
      <text>
        <span fg={hex.primary}>{spinnerAt(frame)}</span>
        <span fg={hex.secondary}> {label}</span>
      </text>
    </box>
  );
};
