import { PaneProvider, usePane } from '@visor/cli-shared/app/pane';
import type { ReactNode } from 'react';

const TEXT_WIDTH = 100;

export const TextColumn = ({ children }: { children: ReactNode }) => {
  const { width, height } = usePane();

  return (
    <PaneProvider value={{ width: Math.min(TEXT_WIDTH, width), height }}>
      <box flexDirection="column" flexGrow={1} flexShrink={1} maxWidth={TEXT_WIDTH}>
        {children}
      </box>
    </PaneProvider>
  );
};
