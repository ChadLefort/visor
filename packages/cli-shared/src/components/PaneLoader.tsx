import { useHex } from '@visor/cli-shared/theme/colors';
import { FRAME_MS, markPixels, scanEye } from '@visor/cli-shared/theme/logo';
import { type ReactNode, useEffect, useState } from 'react';

import { Logo } from './Logo';

type PaneLoaderProps = {
  label: string;
  children?: ReactNode;
};

const SIZE = 8;

/** The mascot at the header's size, its eye scanning side to side like the app's loader. */
export const PaneLoader = ({ label, children }: PaneLoaderProps) => {
  const hex = useHex();

  const [eye, setEye] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setEye(scanEye(performance.now() - start, SIZE)), FRAME_MS);

    return () => clearInterval(timer);
  }, []);

  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <Logo pixels={markPixels(hex.primary, SIZE, eye)} />
      <text fg={hex.muted}>{label}</text>
      {children}
    </box>
  );
};
