import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { pressMove } from '@visor/cli-shared/navigation/moves';
import type { Command } from '@visor/cli-shared/navigation/moves';

import type { ChatLayout } from '../screen/layout';
import { useChatStore } from '../screen/store';
import { useKeyOwners } from './keys';
import { toggleDetails, toggleSidebar } from './leader';
import { leaderMove, writeMove } from './moves';

type ChatKeysOptions = {
  layout: ChatLayout;
  leader: readonly Command[];
  leave: () => void;
};

type Direction = 'h' | 'j' | 'k' | 'l';

const DIRECTIONS: Record<string, Direction> = {
  'ctrl+h': 'h',
  'ctrl+j': 'j',
  'ctrl+k': 'k',
  'ctrl+l': 'l',
};

const useWindowKeys = (layout: ChatLayout) => {
  const store = useChatStore();

  const go = (direction: Direction) => {
    const { pane, key, focus, write, showDetails, showSidebar } = store.getState();

    if (direction === 'h') {
      if (pane === 'details') focus('transcript');
      else showSidebar(true);
    } else if (direction === 'l') {
      if (pane === 'sidebar') write();
      else if (key !== undefined) showDetails(true, 'details');
    } else if (direction === 'k') focus('transcript');
    else write();
  };

  return (key: string) => {
    const state = store.getState();

    const keys: Record<string, () => void> = {
      'ctrl+p': () => state.open('palette'),
      'ctrl+e': () => toggleSidebar(store, layout),
      'ctrl+g': () =>
        state.pane === 'details' && state.tab === 'changes'
          ? state.showDetails(false)
          : state.showTab('changes'),
      ...(state.pane === 'composer' ? { 'ctrl+d': () => toggleDetails(store, layout) } : {}),
      tab: () => go(state.pane === 'details' ? 'h' : 'l'),
    };

    const direction = DIRECTIONS[key];

    if (direction) go(direction);
    else keys[key]?.();

    return direction !== undefined || Object.hasOwn(keys, key);
  };
};

const useFallbackKeys = () => {
  const store = useChatStore();

  return (key: string) => {
    const state = store.getState();
    const { pane, write, setMode, open } = state;
    const choose = leaderMove(state);

    const leavePane = () => {
      write();
      setMode('normal');
    };

    if (pane === 'composer') return false;

    pressMove(
      [
        choose,
        { key: '?', run: choose.run },
        writeMove(state),
        { key: '/', run: () => open('palette') },
        { key: 'esc', run: leavePane },
        { key: 'q', run: leavePane },
      ],
      key,
    );

    return true;
  };
};

export const useChatKeys = ({ layout, leader, leave }: ChatKeysOptions) => {
  const store = useChatStore();
  const { press, listens } = useKeyOwners();
  const windowKey = useWindowKeys(layout);
  const paneKey = useFallbackKeys();

  const interrupt = () => {
    const { overlay, open, leader: choosing, setLeader } = store.getState();

    if (overlay) open(undefined);
    else if (choosing) setLeader(false);
    else leave();
  };

  const take = (event: KeyEvent): boolean => {
    const key = keyName(event);
    const { overlay, leader: choosing, setLeader, pane, open } = store.getState();

    if (key === 'ctrl+c') {
      if (overlay || choosing || !(press(pane, event) || press('conversation', event))) interrupt();

      return true;
    }

    if (overlay) {
      if (listens('overlay')) return press('overlay', event);

      open();

      return true;
    }

    if (choosing) {
      setLeader(false);
      pressMove(leader, key);

      return true;
    }

    const first = key === 'tab' || key === 'linefeed';

    return (
      press('conversation', event) ||
      (first && press(pane, event)) ||
      windowKey(key) ||
      press(pane, event) ||
      paneKey(key)
    );
  };

  useKeyboard((event) => {
    if (event.eventType === 'release' || !take(event)) return;

    event.preventDefault();
    event.stopPropagation();
  });
};
