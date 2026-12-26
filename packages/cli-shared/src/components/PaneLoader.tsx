import { usePane } from '@visor/cli-shared/app/pane';
import { Logo } from '@visor/cli-shared/mascot/Logo';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ReactNode } from 'react';

const LABEL_ROWS = 2;

type PaneLoaderProps = {
  label: string;
  children?: ReactNode;
};

export const PaneLoader = ({ label, children }: PaneLoaderProps) => {
  const hex = useHex();
  const { width, height } = usePane();

  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <Logo width={width} height={height - LABEL_ROWS} />
      <text fg={hex.muted}>{label}</text>
      {children}
    </box>
  );
};
