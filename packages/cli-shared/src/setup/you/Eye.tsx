import { useTerminalDimensions } from '@opentui/react';
import { glancing } from '@visor/cli-shared/mascot/gaze';
import { EyePicture, Mascot } from '@visor/cli-shared/mascot/Mascot';

const MOST_ROWS = 16;

const STEP_ROWS = 16;

type EyeProps = { rowsBelow: number };

export const Eye = ({ rowsBelow }: EyeProps) => {
  const { height } = useTerminalDimensions();

  return (
    <Mascot
      rows={Math.min(MOST_ROWS, height - STEP_ROWS - rowsBelow)}
      gazeAt={glancing}
      Picture={EyePicture}
    />
  );
};
