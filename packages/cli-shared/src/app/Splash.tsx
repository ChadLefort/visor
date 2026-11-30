import { useKeyboard, useTerminalDimensions } from '@opentui/react';
import { INTRO_MS } from '@visor/brand/intro';
import { Logo } from '@visor/cli-shared/components/Logo';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useHex } from '@visor/cli-shared/theme/colors';
import { FRAME_MS, introPixels, markSize } from '@visor/cli-shared/theme/logo';
import { useEffect, useState } from 'react';

type SplashProps = {
  onDone: () => void;
};

export const Splash = ({ onDone }: SplashProps) => {
  const hex = useHex();

  const exit = useExit();
  const { width, height } = useTerminalDimensions();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setElapsed(performance.now() - start), FRAME_MS);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (elapsed >= INTRO_MS) onDone();
  }, [elapsed, onDone]);

  useKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (event.ctrl && event.name === 'c') void exit({ force: true });
    else onDone();
  });

  return (
    <box width="100%" height="100%" alignItems="center" justifyContent="center">
      <Logo pixels={introPixels(hex.primary, elapsed, markSize(width, height))} />
    </box>
  );
};
