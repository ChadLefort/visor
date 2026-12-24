import { useTerminalDimensions } from '@opentui/react';
import { glanceAt } from '@visor/brand/dither/eye';
import { FRAME_MS, useFrame } from '@visor/cli-shared/components/frames';
import { useHex } from '@visor/cli-shared/theme/colors';

import { eyeDots } from './eye-dots';

const LEAST_ROWS = 8;
const MOST_ROWS = 16;

const STEP_ROWS = 16;

const TURN = [0, 0.08, 0.16, 0.24, 0.32];

const gazeAt = (t: number) => {
  const glances = TURN.map((ago) => glanceAt(Math.max(0, t - ago)));

  const mean = (axis: 'x' | 'y') =>
    glances.reduce((sum, glance) => sum + glance[axis], 0) / glances.length;

  return { x: mean('x'), y: mean('y') };
};

export const Eye = () => {
  const hex = useHex();
  const { height } = useTerminalDimensions();
  const t = (useFrame() * FRAME_MS) / 1000;
  const rows = Math.min(MOST_ROWS, Math.max(LEAST_ROWS, height - STEP_ROWS));

  return (
    <box flexDirection="column" alignItems="center" flexShrink={0}>
      {eyeDots(hex, rows, gazeAt(t), t).map((line, row) => (
        <text key={row}>
          {line.map(({ char, fg }, column) => (
            <span key={column} fg={fg}>
              {char}
            </span>
          ))}
        </text>
      ))}
    </box>
  );
};
