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

const backKeys = new Set(['h', 'q', 'escape']);

const getModifiedKey = (key: string, shift: boolean) => (shift ? `shift+${key}` : key);

const getBackScrollAction = (key: string, canGoBack: boolean): VimScrollAction => {
  if (!canGoBack) return null;

  if (backKeys.has(key)) return 'back';

  return null;
};

export const getVimScrollAction = (
  key: string,
  shift: boolean,
  canGoBack: boolean,
): VimScrollAction =>
  keyActions[getModifiedKey(key, shift)] ?? keyActions[key] ?? getBackScrollAction(key, canGoBack);
