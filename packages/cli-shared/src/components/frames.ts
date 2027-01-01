import { useEffect } from 'react';
import { create } from 'zustand';

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
export const FRAME_MS = 80;

const useFrameStore = create<{ frame: number }>()(() => ({ frame: 0 }));

let watching = 0;
let timer: ReturnType<typeof setInterval> | undefined;

const watch = () => {
  watching += 1;

  timer ??= setInterval(
    () => useFrameStore.setState(({ frame }) => ({ frame: frame + 1 })),
    FRAME_MS,
  );

  return () => {
    watching -= 1;

    if (watching) return;

    clearInterval(timer);
    timer = undefined;
  };
};

export const useFrame = () => {
  useEffect(watch, []);

  return useFrameStore((state) => state.frame);
};

export const spinnerAt = (frame: number) => SPINNER[frame % (SPINNER.length * 2)] ?? SPINNER[0];
