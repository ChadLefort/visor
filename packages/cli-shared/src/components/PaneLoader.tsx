import { usePane } from '@visor/cli-shared/app/pane';
import { useHex } from '@visor/cli-shared/theme/colors';
import { FRAME_MS } from '@visor/cli-shared/theme/logo';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { Logo } from './Logo';

type PaneLoaderProps = {
  label: string;
  children?: ReactNode;
};

export const PaneLoader = ({ label, children }: PaneLoaderProps) => {
  const hex = useHex();
  const pane = usePane();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setElapsed(performance.now() - start), FRAME_MS);

    return () => clearInterval(timer);
  }, []);

  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <Logo width={pane.width} height={pane.height - 2} elapsed={elapsed} />
      <text fg={hex.muted}>{label}</text>
      {children}
    </box>
  );
};
