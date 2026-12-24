import type { KeyEvent } from '@opentui/core';
import { useKeyboard } from '@opentui/react';
import { useNavigation } from '@visor/cli-shared/hooks/useNavigation';
import { useInputLockStore } from '@visor/cli-shared/input-lock/store';
import { isPopupOpen } from '@visor/cli-shared/popup/page-popups';
import { showGoTo } from '@visor/cli-shared/shortcuts/GoTo';
import { useShortcuts } from '@visor/cli-shared/shortcuts/useShortcuts';
import { useEffect, useState } from 'react';

import type { AppDefinition, Section, ViewTable } from './definition';
import { focusPane, isPaneFocused, isPaneKey, leavesPane, useFocusStore } from './focus';
import { homeSection, rootView, sectionFor } from './sections';
import type { View } from './view';

const PANE_KEYS = new Set(['return', 'l', 'right', 'tab']);

type UseShellOptions = {
  definition: AppDefinition;
  initialView?: View;
  arrival?: View;
  exit: () => void;
};

const useSectionViews = (
  sections: Section[],
  views: ViewTable,
  start: View,
  opened: View | undefined,
  railless: boolean,
  exit: () => void,
) => {
  const [sectionId, setSectionId] = useState(() => sectionFor(sections, views, opened ?? start).id);

  const { entry, depth, pop, reset, ...navigation } = useNavigation(start, opened);

  const push = (view: View) => {
    navigation.push(view);
    focusPane(true);
  };

  const section = sections.find((item) => item.id === sectionId) ?? homeSection;

  const select = (next: Section) => {
    if (next.id === section.id) return;

    setSectionId(next.id);
    reset(rootView(next));
  };

  const navigate = (view: View) => {
    const next = sectionFor(sections, views, view);
    const root = rootView(next);
    const isRoot = view.name === root.name;

    setSectionId(next.id);
    reset(isRoot ? view : root);
    focusPane(true);

    if (!isRoot) push(view);
  };

  const back = () => {
    if (depth > 1) return pop();

    if (railless) return exit();

    focusPane(false);
  };

  return { section, entry, push, pop, select, navigate, back };
};

type ShellKeysOptions = {
  fullScreen: boolean;
  sections: Section[];
  section: Section;
  railless: boolean;
  select: (next: Section) => void;
  exit: () => void;
  takeShortcut: (event: KeyEvent) => boolean;
};

const useShellKeys = ({
  fullScreen,
  sections,
  section,
  railless,
  select,
  exit,
  takeShortcut,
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

  useKeyboard((event) => {
    if (event.eventType !== 'press' || fullScreen || isPopupOpen()) return;

    if (event.ctrl && event.name === 'c') return exit();

    if (takeShortcut(event) || railless || useInputLockStore.getState().locked) return;

    // A view mounted after the shell hears keys after it, so a key the shell takes stops here.
    if (!isPaneFocused()) {
      event.stopPropagation();
      railKey(event);
    } else if (leavesPane(event)) {
      event.stopPropagation();
      focusPane(false);
    }
  });
};

export const useShell = ({ definition, initialView, arrival, exit }: UseShellOptions) => {
  const groups = [[homeSection], ...definition.sections];
  const sections = groups.flat();
  const railless = Boolean(initialView);
  const home = arrival ? sectionFor(sections, definition.views, arrival) : homeSection;
  const start = initialView ?? rootView(home);
  const views = useSectionViews(sections, definition.views, start, arrival, railless, exit);
  const { section, entry, push, pop, back, navigate } = views;
  const paneFocused = useFocusStore((state) => state.pane);
  const fullScreen = definition.views[entry.view.name]?.fullScreen === true;

  const { openKeys, takeKey } = useShortcuts({
    page: entry.page,
    sections,
    navigate,
    openGoTo: () => showGoTo({ sections, navigate }),
  });

  const startsInPane = railless || arrival !== undefined;

  useEffect(() => {
    focusPane(startsInPane);
  }, [startsInPane]);

  useShellKeys({
    fullScreen,
    sections,
    section,
    railless,
    select: views.select,
    exit,
    takeShortcut: takeKey,
  });

  return {
    groups,
    sections,
    section,
    entry,
    fullScreen,
    railless,
    paneFocused,
    openKeys,
    openSection: (next: Section) => navigate(rootView(next)),
    context: { push, pop, exit, back },
  };
};
