import { useKeyboard, useTerminalDimensions } from '@opentui/react';
import { INTRO_MS } from '@visor/brand/intro';
import { Logo } from '@visor/cli-shared/components/Logo';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useHex } from '@visor/cli-shared/theme/colors';
import { FRAME_MS, introPixels } from '@visor/cli-shared/theme/logo';
import { useEffect, useState } from 'react';

// As many pixels across as fit with room around it, fewer in a small terminal. Past 40 each pixel
// covers less than one and a quarter of the mark's, too few to smooth its dithered shading.
const SIZES = [40, 32, 24, 16];

export const splashSize = (width: number, height: number) =>
  SIZES.find((size) => size <= width - 8 && size / 2 <= height - 4) ?? 8;

type SplashProps = {
  onDone: () => void;
};

/**
 * The app's launch intro in the terminal: the mascot builds, its eye flickers on and looks around
 * once. Any key skips it, and Ctrl-C still quits.
 */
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
      <Logo pixels={introPixels(hex.primary, elapsed, splashSize(width, height))} />
    </box>
  );
};
