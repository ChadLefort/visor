import type { ScrollBoxRenderable } from '@opentui/core';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { pressMove, STEPS } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { useEffect, useEffectEvent, useRef } from 'react';

import { usePaneMoves } from '../keys/keys';
import { leaderMove, writeMove } from '../keys/moves';
import { useOpenNeed } from '../needs/useOpenNeed';
import { useChat, useChatStore } from '../screen/store';
import type { ChatState } from '../screen/store';
import { chatOf } from './chat-groups';
import type { ChatGroup } from './chat-groups';
import { headingKey, listedGroups, listStops, NEW_CHAT } from './list-rows';
import type { ListedGroup, ListStop } from './list-rows';
import { useOpenActions } from './useOpenActions';
import { useRowSteps } from './useRowSteps';

export const rowId = (key: string) => `sidebar-${key}`;

type ChatListOptions = { groups: readonly ChatGroup[]; current?: string };

const holdsChat = (stop: ListStop) =>
  stop.kind === 'chat' || (stop.kind === 'need' && chatOf(stop.need) !== undefined);

export const hasMenu = (stop: ListStop) =>
  holdsChat(stop) || (stop.kind === 'need' && stop.need.kind === 'need');

type Selected = Pick<ChatState, 'selected'>;

const useListActions = () => {
  const store = useChatStore();
  const openNeed = useOpenNeed();
  const openActions = useOpenActions();

  const fold = ({ id, folded, first }: ListedGroup) => {
    const { foldGroup, select } = store.getState();

    foldGroup(id, !folded);
    select('sidebar', folded ? first : headingKey(id));
  };

  const open = (stop: ListStop) => {
    const { newChat, openChat, toggleAllNeeds } = store.getState();

    if (stop.kind === 'new') newChat();
    else if (stop.kind === 'more') toggleAllNeeds();
    else if (stop.kind === 'heading') fold(stop.group);
    else if (stop.kind === 'need') openNeed(stop.need);
    else openChat(stop.key);
  };

  const menu = (stop: ListStop) => {
    const { picked, setPicked, open: show } = store.getState();

    if (!holdsChat(stop)) return show('need-actions', stop.key);

    if (!picked.includes(stop.key)) setPicked([]);

    openActions(stop.key);
  };

  return { fold, open, menu };
};

type ListActions = ReturnType<typeof useListActions> & { step: ReturnType<typeof useRowSteps> };

const OPEN_WORDS: Partial<Record<ListStop['kind'], string>> = { heading: 'Unfold', more: 'Show' };

const rowMoves = (
  state: ChatState,
  stop: ListStop | undefined,
  { fold, step }: ListActions,
): PaneMove[] => {
  const { picked, setPicked, togglePicked } = state;
  const group = stop && 'group' in stop && !stop.group.folded ? stop.group : undefined;
  const up = stop && step(stop.key, -1);
  const down = stop && step(stop.key, 1);

  return [
    ...(stop && holdsChat(stop)
      ? [
          {
            key: 't',
            label: picked.includes(stop.key) ? 'Unselect' : 'Select',
            run: () => togglePicked(stop.key),
          },
        ]
      : []),
    ...(picked.length ? [{ key: 'esc', label: 'Clear', run: () => setPicked([]) }] : []),
    ...(group ? [{ key: 'h', label: 'Fold', run: () => fold(group) }] : []),
    ...(up ? [{ key: 'K', run: up }] : []),
    ...(down ? [{ key: 'J', run: down }] : []),
  ];
};

const listMoves = (
  state: ChatState,
  { stop, actions }: { stop?: ListStop; actions: ListActions },
): PaneMove[] => [
  STEPS,
  ...(stop
    ? [{ key: 'enter', label: OPEN_WORDS[stop.kind] ?? 'Open', run: () => actions.open(stop) }]
    : []),
  ...(stop && hasMenu(stop) ? [{ key: 'r', label: 'Actions', run: () => actions.menu(stop) }] : []),
  ...rowMoves(state, stop, actions),
  leaderMove(state),
  writeMove(state),
  { key: 'n', run: state.newChat },
];

const useOnceDrawn = (active: boolean, run: () => void) => {
  const onDrawn = useEffectEvent(run);

  useEffect(() => {
    if (!active) return;

    const drawn = setImmediate(() => onDrawn());

    return () => clearImmediate(drawn);
  }, [active]);
};

export const useChatList = ({ groups, current }: ChatListOptions) => {
  const store = useChatStore();
  const box = useRef<ScrollBoxRenderable>(null);
  const folded = useChat((state) => state.foldedGroups);
  const allNeeds = useChat((state) => state.allNeeds);
  const actions = { ...useListActions(), step: useRowSteps(groups) };
  const focused = useChat((state) => state.pane === 'sidebar' && !state.overlay);
  const listed = listedGroups(groups, { folded, allNeeds, current });
  const stops = [NEW_CHAT, ...listStops(listed)];

  const chosenIn = ({ selected }: Selected) =>
    stops.find(({ key }) => key === selected.sidebar) ??
    stops.find(({ key }) => key === current) ??
    stops[0];

  const selected = useChat((state) => chosenIn(state)?.key);

  const movesNow = (state: ChatState) => listMoves(state, { stop: chosenIn(state), actions });

  usePaneMoves('sidebar', movesNow, (event) => {
    const key = keyName(event);
    const state = store.getState();
    const at = stops.findIndex((stop) => stop.key === chosenIn(state)?.key);

    if (key === 'o' || key === 'l') return pressMove(movesNow(state), 'enter');

    const move = (to: number) => {
      const next = stops[Math.min(stops.length - 1, Math.max(0, to))];

      if (!next) return;

      state.select('sidebar', next.key);
      box.current?.scrollChildIntoView(rowId(next.key));
    };

    if (key === 'j' || key === 'down') move(at + 1);
    else if (key === 'k' || key === 'up') move(at - 1);
    else if (key === 'g') move(0);
    else if (key === 'G') move(stops.length - 1);
    else return false;

    return true;
  });

  useOnceDrawn(focused, () => {
    if (selected) box.current?.scrollChildIntoView(rowId(selected));
  });

  return { box, listed, selected: focused ? selected : undefined, ...actions };
};
