import { useHex } from '@visor/cli-shared/theme/colors';
import { useEffect, useState } from 'react';

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const FRAME_MS = 80;
// Ticks to fade from full to dim, and as many back.
const PULSE_STEPS = 15;

type SpinnerProps = {
  label: string;
};

const pulseAt = (tick: number) => {
  const step = Math.abs((tick % (PULSE_STEPS * 2)) - PULSE_STEPS);
  const t = step / PULSE_STEPS;
  const eased = t * (2 - t); // outQuad

  return 0.4 + 0.6 * eased;
};

export const Spinner = ({ label }: SpinnerProps) => {
  const hex = useHex();

  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), FRAME_MS);

    return () => clearInterval(timer);
  }, []);

  return (
    <box opacity={pulseAt(tick)}>
      <text>
        <span fg={hex.primary}>{SPINNER_FRAMES[tick % SPINNER_FRAMES.length]}</span>
        <span fg={hex.secondary}> {label}</span>
      </text>
    </box>
  );
};
