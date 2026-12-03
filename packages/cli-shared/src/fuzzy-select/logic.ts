import { getJumpNavigationAction } from '@visor/cli-shared/navigation/menu-navigation';

type SearchModeHandlers = {
  setNormalMode: () => void;
  focusNext: () => void;
  focusPrev: () => void;
  pageDown: () => void;
  pageUp: () => void;
  selectCurrent: () => void;
};

type SearchModeAction = 'normal' | 'next' | 'prev' | 'page-down' | 'page-up' | 'select' | null;

const searchModeActions: Record<string, Exclude<SearchModeAction, null>> = {
  escape: 'normal',
  down: 'next',
  up: 'prev',
  'ctrl+d': 'page-down',
  'ctrl+u': 'page-up',
  return: 'select',
};

const getModifiedKey = (key: string, ctrl: boolean) => (ctrl ? `ctrl+${key}` : key);

const navigationActionHandlers = {
  next: (handlers: Pick<SearchModeHandlers, 'focusNext'>) => handlers.focusNext(),
  prev: (handlers: Pick<SearchModeHandlers, 'focusPrev'>) => handlers.focusPrev(),
  'page-down': (handlers: Pick<SearchModeHandlers, 'pageDown'>) => handlers.pageDown(),
  'page-up': (handlers: Pick<SearchModeHandlers, 'pageUp'>) => handlers.pageUp(),
  select: (handlers: Pick<SearchModeHandlers, 'selectCurrent'>) => handlers.selectCurrent(),
};

const searchModeActionHandlers: Record<
  Exclude<SearchModeAction, null>,
  (handlers: SearchModeHandlers) => void
> = {
  normal: (handlers) => handlers.setNormalMode(),
  ...navigationActionHandlers,
};

export const handleSearchModeKey = (key: string, ctrl: boolean, handlers: SearchModeHandlers) => {
  const action = searchModeActions[getModifiedKey(key, ctrl)] ?? searchModeActions[key];

  if (!action) return false;

  searchModeActionHandlers[action](handlers);

  return true;
};

export type NormalModeHandlers = {
  setSearchMode: () => void;
  focusNext: () => void;
  focusPrev: () => void;
  pageDown: () => void;
  pageUp: () => void;
  selectCurrent: () => void;
  backOrClear: () => void;
  clearQuery: () => void;
  jumpToStart: () => void;
  jumpToEnd: () => void;
};

export type NormalModeState = {
  lastKey: string;
  lastGPress: number;
};

type NormalModeAction =
  'search' | 'next' | 'prev' | 'page-down' | 'page-up' | 'select' | 'back' | null;

const normalModeActions: Record<string, Exclude<NormalModeAction, null>> = {
  '/': 'search',
  j: 'next',
  down: 'next',
  k: 'prev',
  up: 'prev',
  'ctrl+d': 'page-down',
  pagedown: 'page-down',
  'ctrl+u': 'page-up',
  pageup: 'page-up',
  l: 'select',
  return: 'select',
  h: 'back',
  q: 'back',
  escape: 'back',
};

const resetNormalModeState = (): NormalModeState => ({ lastKey: '', lastGPress: 0 });

const normalModeActionHandlers: Record<
  Exclude<NormalModeAction, null>,
  (handlers: NormalModeHandlers) => void
> = {
  search: (handlers) => handlers.setSearchMode(),
  back: (handlers) => handlers.backOrClear(),
  ...navigationActionHandlers,
};

const getSimpleNormalModeAction = (key: string, ctrl: boolean): NormalModeAction =>
  normalModeActions[getModifiedKey(key, ctrl)] ?? normalModeActions[key] ?? null;

const handleNormalModeAction = (
  action: Exclude<NormalModeAction, null>,
  handlers: NormalModeHandlers,
): NormalModeState => {
  normalModeActionHandlers[action](handlers);

  return resetNormalModeState();
};

const getClearQueryState = (key: string, state: NormalModeState, handlers: NormalModeHandlers) => {
  if (key !== 'd') return null;

  if (state.lastKey === 'd') {
    handlers.clearQuery();

    return resetNormalModeState();
  }

  return { lastKey: 'd', lastGPress: 0 };
};

const getJumpState = (
  key: string,
  shift: boolean,
  handlers: NormalModeHandlers,
  state: NormalModeState,
) => {
  const jumpAction = getJumpNavigationAction(key, shift, state.lastGPress);

  if (jumpAction === 'end') {
    handlers.jumpToEnd();

    return resetNormalModeState();
  }

  if (jumpAction === 'start') {
    handlers.jumpToStart();

    return resetNormalModeState();
  }

  if (jumpAction === 'record') {
    return { lastKey: '', lastGPress: Date.now() };
  }

  return resetNormalModeState();
};

export const handleNormalModeKey = (
  key: string,
  ctrl: boolean,
  shift: boolean,
  handlers: NormalModeHandlers,
  state: NormalModeState,
): NormalModeState => {
  const action = getSimpleNormalModeAction(key, ctrl);

  if (action) return handleNormalModeAction(action, handlers);

  return getClearQueryState(key, state, handlers) ?? getJumpState(key, shift, handlers, state);
};

export const fuzzyMatch = (query: string, target: string): boolean => {
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  let qi = 0;

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }

  return qi === q.length;
};
