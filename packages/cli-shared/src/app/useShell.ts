import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { useGlobalKeybinds } from '@visor/cli-shared/hooks/useGlobalKeybinds';
import { useNavigation } from '@visor/cli-shared/hooks/useNavigation';
import { isWhichKeyActive } from '@visor/cli-shared/hooks/useWhichKeyLock';
import { useInputLockStore } from '@visor/cli-shared/utils/input-lock/store';
import { isLeaderKey, leaderTree } from '@visor/cli-shared/utils/keybind-sequences';
import { useEffect, useState } from 'react';

import type { View } from '../types/view';
import type { AppDefinition, Section, ViewTable } from './definition';
import { focusPane, isPaneFocused, isPaneKey, isRailKey, useFocusStore } from './focus';
import { homeSection, rootView, sectionFor } from './sections';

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
  const { currentView, viewStack, restoredSelection, push, pop, reset } = useNavigation(start);
  const section = sections.find((item) => item.id === sectionId) ?? homeSection;

  // Keeps a section's views when it's the one already open.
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
    push,
    pop,
    select,
    navigate,
    goHome,
    back,
  };
};

type ShellKeysOptions = {
  sections: Section[];
  section: Section;
  railless: boolean;
  select: (next: Section) => void;
  exit: () => void;
  /** The leader keys, which hear every key the rail doesn't take. */
  leader: (key: string) => void;
};

// The keys the rail takes while it has focus, and the ones that move focus between it and the pane.
const useShellKeys = ({ sections, section, railless, select, exit, leader }: ShellKeysOptions) => {
  const railKey = (event: KeyEvent) => {
    const index = sections.indexOf(section);
    const shortcut = sections.find((item) => item.key === event.name);

    if (event.name === 'j' || event.name === 'down')
      return select(sections[Math.min(index + 1, sections.length - 1)] ?? section);

    if (event.name === 'k' || event.name === 'up')
      return select(sections[Math.max(index - 1, 0)] ?? section);

    if (PANE_KEYS.has(event.name) || isPaneKey(event)) return focusPane(true);

    if (event.name === 'q') return exit();

    if (shortcut && !event.ctrl && !event.meta) {
      select(shortcut);
      focusPane(true);
    }
  };

  // The rail looks first, so a key that continues a leader sequence never moves it.
  const takenByRail = (event: KeyEvent) => {
    if (
      railless ||
      useInputLockStore.getState().locked ||
      isWhichKeyActive() ||
      isLeaderKey(event.name)
    )
      return false;

    // A view mounted after the shell hears keys after it, so a key the shell takes stops here.
    if (!isPaneFocused()) {
      event.stopPropagation();
      railKey(event);

      return true;
    }

    if (isRailKey(event) || event.name === 'tab') {
      event.stopPropagation();
      focusPane(false);

      return true;
    }

    return false;
  };

  useKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (event.ctrl && event.name === 'c') return exit();

    if (!takenByRail(event)) leader(event.name);
  });
};

/**
 * Which section is open, the views opened inside it, and whether keys go to the rail or the pane.
 * A view a command opens stands alone, without the rail, and backing out of it leaves.
 */
export const useShell = ({ definition, initialView, exit }: UseShellOptions) => {
  const sections = [homeSection, ...definition.sections];
  const railless = Boolean(initialView);
  const start = initialView ?? rootView(homeSection);
  const views = useSectionViews(sections, definition.views, start, railless, exit);
  const { section, currentView, restoredSelection, push, pop, back } = views;
  const paneFocused = useFocusStore((state) => state.pane);

  useEffect(() => {
    focusPane(railless);
  }, [railless]);

  const tree = leaderTree(definition.views, sections);

  const leader = useGlobalKeybinds({
    tree,
    goHome: views.goHome,
    navigate: views.navigate,
  });

  useShellKeys({ sections, section, railless, select: views.select, exit, leader: leader.onKey });

  return {
    sections,
    section,
    currentView,
    railless,
    paneFocused,
    whichKeyPrefix: leader.whichKeyPrefix,
    leaderTree: tree,
    context: { push, pop, restoredSelection, exit, back },
  };
};
