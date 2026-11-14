export type NameInputMode = 'normal' | 'insert';

type NameInputAction =
  | { type: 'none' }
  | { type: 'set-mode'; mode: NameInputMode }
  | { type: 'submit' }
  | { type: 'back' }
  | { type: 'record-delete' }
  | { type: 'clear' }
  | { type: 'reset-last-key' };

const insertModeActions: Record<string, NameInputAction> = {
  escape: { type: 'set-mode', mode: 'normal' },
  return: { type: 'submit' },
};

const normalModeActions: Record<string, NameInputAction> = {
  i: { type: 'set-mode', mode: 'insert' },
  return: { type: 'submit' },
  h: { type: 'back' },
  q: { type: 'back' },
  escape: { type: 'back' },
};

const getInsertModeAction = (key: string): NameInputAction =>
  insertModeActions[key] ?? { type: 'none' };

const getNormalModeAction = (key: string, lastKey: string): NameInputAction => {
  if (key !== 'd') return normalModeActions[key] ?? { type: 'reset-last-key' };

  return lastKey === 'd' ? { type: 'clear' } : { type: 'record-delete' };
};

export const getNameInputAction = (mode: NameInputMode, key: string, lastKey: string) =>
  mode === 'insert' ? getInsertModeAction(key) : getNormalModeAction(key, lastKey);
