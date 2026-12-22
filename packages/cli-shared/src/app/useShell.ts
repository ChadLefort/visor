import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { useGlobalKeybinds } from '@visor/cli-shared/hooks/useGlobalKeybinds';
import { useNavigation } from '@visor/cli-shared/hooks/useNavigation';
import { useInputLockStore } from '@visor/cli-shared/input-lock/store';
import { isPopupOpen } from '@visor/cli-shared/popup/page-popups';
import { isLeaderKey, leaderTree } from '@visor/cli-shared/which-key/keybind-sequences';
import { isWhichKeyActive } from '@visor/cli-shared/which-key/store';
import { useEffect, useState } from 'react';

import type { AppDefinition, Section, ViewTable } from './definition';
import { focusPane, isPaneFocused, isPaneKey, leavesPane, useFocusStore } from './focus';
import { homeSection, rootView, sectionFor } from './sections';
import type { View } from './view';

const PANE_KEYS = new Set(['return', 'l', 'right', 'tab']);

type UseShellOptions = {
  definition: AppDefinition;
  initialView?: View;
  exit: () => void;
};

const useSectionViews = (
  sections: Section[],
  views: ViewTable,
  start: View,
  railless: boolean,
  exit: () => void,
) => {
  const [sectionId, setSectionId] = useState(() => sectionFor(sections, views, start).id);

  const { currentView, viewStack, restoredSelection, page, push, pop, reset } =
    useNavigation(start);

  const section = sections.find((item) => item.id === sectionId) ?? homeSection;

  const select = (next: Section) => {
    if (next.id === section.id) return;

    setSectionId(next.id);
    reset(rootView(next));
  };

  const navigate = (view: View) => {
    const next = sectionFor(sections, views, view);
    const root = rootView(next);

    setSectionId(next.id);
    reset(root);

    if (view.name !== root.name) push(view);

    focusPane(true);
  };

  const goHome = () => {
    setSectionId(homeSection.id);
    reset(rootView(homeSection));
    focusPane(railless);
  };

  const back = () => {
    if (viewStack.length > 1) return pop();

    if (railless) return exit();

    focusPane(false);
  };

  return {
    section,
    currentView,
    viewStack,
    restoredSelection,
    page,
    push,
    pop,
    select,
    navigate,
    goHome,
    back,
  };
};

type ShellKeysOptions = {
  fullScreen: boolean;
  sections: Section[];
  section: Section;
  railless: boolean;
  select: (next: Section) => void;
  exit: () => void;
  leader: (key: string) => void;
};

const useShellKeys = ({
  fullScreen,
  sections,
  section,
  railless,
  select,
  exit,
  leader,
}: ShellKeysOptions) => {
  const railKey = (event: KeyEvent) => {
    const index = sections.indexOf(section);
    const shortcut = sections.find((item) => item.key === event.name);

    if (event.name === 'j' || event.name === 'down') {
      return select(sections[Math.min(index + 1, sections.length - 1)] ?? section);
    }

    if (event.name === 'k' || event.name === 'up') {
      return select(sections[Math.max(index - 1, 0)] ?? section);
    }

    if (PANE_KEYS.has(event.name) || isPaneKey(event)) return focusPane(true);

    if (event.name === 'q') return exit();

    if (shortcut && !event.ctrl && !event.meta) {
      select(shortcut);
      focusPane(true);
    }
  };

  const takenByRail = (event: KeyEvent) => {
    if (
      railless ||
      useInputLockStore.getState().locked ||
      isWhichKeyActive() ||
      isLeaderKey(event.name)
    ) {
      return false;
    }

    // A view mounted after the shell hears keys after it, so a key the shell takes stops here.
    if (!isPaneFocused()) {
      event.stopPropagation();
      railKey(event);

      return true;
    }

    if (leavesPane(event)) {
      event.stopPropagation();
      focusPane(false);

      return true;
    }

    return false;
  };

  useKeyboard((event) => {
    if (event.eventType !== 'press' || fullScreen || isPopupOpen()) return;

    if (event.ctrl && event.name === 'c') return exit();

    if (!takenByRail(event)) leader(event.name);
  });
};

export const useShell = ({ definition, initialView, exit }: UseShellOptions) => {
  const groups = [[homeSection], ...definition.sections];
  const sections = groups.flat();
  const railless = Boolean(initialView);
  const start = initialView ?? rootView(homeSection);
  const views = useSectionViews(sections, definition.views, start, railless, exit);
  const { section, currentView, viewStack, restoredSelection, page, push, pop, back } = views;
  const paneFocused = useFocusStore((state) => state.pane);
  const fullScreen = definition.views[currentView.name]?.fullScreen === true;

  useEffect(() => {
    focusPane(railless);
  }, [railless]);

  const tree = leaderTree(definition.views, sections);

  const leader = useGlobalKeybinds({
    tree,
    goHome: views.goHome,
    navigate: views.navigate,
  });

  useShellKeys({
    fullScreen,
    sections,
    section,
    railless,
    select: views.select,
    exit,
    leader: leader.onKey,
  });

  return {
    groups,
    sections,
    section,
    currentView,
    depth: viewStack.length,
    page,
    fullScreen,
    railless,
    paneFocused,
    whichKeyPrefix: leader.whichKeyPrefix,
    leaderTree: tree,
    context: { push, pop, restoredSelection, exit, back },
  };
};
