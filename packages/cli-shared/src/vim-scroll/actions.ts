import { isBackKey } from '@visor/cli-shared/navigation/keyboard';

export type VimScrollAction =
  'step-down' | 'step-up' | 'half-down' | 'half-up' | 'end' | 'start' | 'back' | null;

const keyActions: Record<string, Exclude<VimScrollAction, 'back' | null>> = {
  j: 'step-down',
  down: 'step-down',
  k: 'step-up',
  up: 'step-up',
  d: 'half-down',
  u: 'half-up',
  g: 'start',
  'shift+g': 'end',
};

const getModifiedKey = (key: string, shift: boolean) => (shift ? `shift+${key}` : key);

export const getVimScrollAction = (
  key: string,
  shift: boolean,
  canGoBack: boolean,
): VimScrollAction =>
  keyActions[getModifiedKey(key, shift)] ??
  keyActions[key] ??
  (canGoBack && isBackKey(key) ? 'back' : null);
