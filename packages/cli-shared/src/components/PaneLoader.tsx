import { usePane } from '@visor/cli-shared/app/pane';
import { scanning } from '@visor/cli-shared/mascot/gaze';
import { MarkPicture, Mascot } from '@visor/cli-shared/mascot/Mascot';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

const MOST_ROWS = 12;

const LABEL_ROWS = 2;

type PaneLoaderProps = {
  label: string;
  children?: ReactNode;
};

export const PaneLoader = ({ label, children }: PaneLoaderProps) => {
  const hex = useHex();
  const { height } = usePane();

  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <Mascot
        rows={Math.min(MOST_ROWS, height - LABEL_ROWS)}
        gazeAt={scanning}
        Picture={MarkPicture}
      />
      <text fg={hex.muted}>{label}</text>
      {children}
    </box>
  );
};
