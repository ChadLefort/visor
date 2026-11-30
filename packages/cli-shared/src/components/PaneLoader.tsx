import { usePane } from '@visor/cli-shared/app/pane';
import { useHex } from '@visor/cli-shared/theme/colors';
import { FRAME_MS, markPixels, markSize, scanEye } from '@visor/cli-shared/theme/logo';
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
  const size = markSize(pane.width, pane.height - 2);
  const [eye, setEye] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setEye(scanEye(performance.now() - start, size)), FRAME_MS);

    return () => clearInterval(timer);
  }, [size]);

  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <Logo pixels={markPixels(hex.primary, size, eye)} />
      <text fg={hex.muted}>{label}</text>
      {children}
    </box>
  );
};
