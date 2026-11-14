import { useSyncExternalStore } from 'react';

const unchanging = () => () => {};

export const useEditorBridge = () =>
  useSyncExternalStore(
    unchanging,
    () => window.visorEditor,
    () => undefined,
  );
