import { useStore } from 'zustand';

import { layout } from '~/web/preferences/layout';

export const clampTerminalHeight = (height: number) =>
  Math.round(Math.min(Math.max(height, 160), innerHeight * 0.85));

export const useTerminalHeight = () => {
  const height = useStore(layout, (state) => state.terminalHeight);

  return [
    clampTerminalHeight(height),
    (next: number) => layout.setState({ terminalHeight: next }),
  ] as const;
};
