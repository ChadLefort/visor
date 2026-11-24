import { hasShortcut } from '@visor/ui/commands/registry';
import {
  createKeyReader,
  isModifierOnly,
  matchesAction,
  subscribeKeybindings,
} from '@visor/ui/keys/keymap';
import {
  COLLECTION,
  isControlsPane,
  lightNode,
  MODAL,
  POPOVER_LIST,
  VIM_ATTRIBUTE,
  VIM_SELECTOR,
  vimKeyOwner,
} from '@visor/ui/vim/dom';
import { deepActiveElement, isEditable, pressMotion } from '@visor/ui/vim/keys';
import { createMotionReader, type MotionKey } from '@visor/ui/vim/motions';
import { useVimPreference } from '@visor/ui/vim/preference';
import {
  focusPane,
  liftPane,
  moveAcrossColumns,
  pageScroller,
  scrollPage,
} from '@visor/ui/vim/regions';
import { useEffect, useEffectEvent, useState } from 'react';

import { leaveControls, moveInControls } from './controls';
import { moveThroughPane, ROW_TARGET } from './pane-rows';
import { switchTab } from './tabs';

type MotionReader = ReturnType<typeof createMotionReader>;

const PANES = {
  'nav.pane-left': 'left',
  'nav.pane-right': 'right',
  'nav.pane-down': 'down',
  'nav.pane-up': 'up',
} as const;

const PANE_ACTIONS = Object.keys(PANES) as (keyof typeof PANES)[];

type PaneReader = ReturnType<typeof createKeyReader<keyof typeof PANES>>;

const SECTIONS = {
  'nav.next-section': 'section-down',
  'nav.previous-section': 'section-up',
} as const;

// A picker's prompt in normal mode, like the palette's or the code finder's.
const PROMPT_NORMAL = `[${VIM_ATTRIBUTE.mode}="normal"]`;

// A Vim box, or a picker's prompt, in normal mode.
const VIM_NORMAL = `[${VIM_ATTRIBUTE.editor}="normal"]:not(${VIM_SELECTOR.pending}), ${PROMPT_NORMAL}`;

const SECTION_ACTIONS = Object.keys(SECTIONS) as (keyof typeof SECTIONS)[];

const TABS = { 'nav.next-tab': 1, 'nav.previous-tab': -1 } as const;

const TAB_ACTIONS = Object.keys(TABS) as (keyof typeof TABS)[];

type Readers = {
  motion: MotionReader;
  pane: PaneReader;
  section: ReturnType<typeof createKeyReader<keyof typeof SECTIONS>>;
  tab: ReturnType<typeof createKeyReader<keyof typeof TABS>>;
};

const claimer = (event: KeyboardEvent) => () => {
  event.preventDefault();
  event.stopPropagation();
};

// A picker's prompt keeps Ctrl+J and Ctrl+K for its results, unless the prompt is a pane of its
// own, like the palette's search field above its filters.
const resultKey = (event: KeyboardEvent, target: Element) => {
  const prompt = target.closest(VIM_SELECTOR.mode);

  if (!prompt || prompt.contains(target.closest(VIM_SELECTOR.pane))) return false;

  return matchesAction(event, 'picker.next') || matchesAction(event, 'picker.previous');
};

// The last key that moved, or started moving, between panes, which keeps the dim where it landed.
let paneKeyed: Event | undefined;

// Off macOS an app shortcut like Search code's Ctrl+K is the same chord, and it wins.
const paneKey = (event: KeyboardEvent, target: Element, readers: Readers) => {
  const pane =
    target.closest(POPOVER_LIST) || hasShortcut(event) || resultKey(event, target)
      ? undefined
      : readers.pane(event);

  if (!pane) return false;

  paneKeyed = event;

  readers.motion.reset();

  // A pane edge is a no-op, not macOS's Ctrl+L command to center the editor's selection.
  claimer(event)();

  if (pane !== 'pending') focusPane(target, PANES[pane]);

  return true;
};

// Without tabs, H and L go back and forward, outside dialogs (a Git window too) and fields. Popover
// menus never get here, since tabKey leaves them their keys.
const goesBack = (target: Element) => {
  const light = lightNode(target);

  return !isEditable(target) && light instanceof Element && !light.closest(MODAL);
};

// H and L switch tabs, outside text fields or from a picker's prompt in normal mode.
const tabKey = (event: KeyboardEvent, target: Element, readers: Readers) => {
  const tab = target.closest(POPOVER_LIST) ? undefined : readers.tab(event);

  if (!tab || tab === 'pending') return false;

  if (!switchTab(target, TABS[tab])) {
    if (!goesBack(target)) return false;

    history.go(TABS[tab]);
  }

  readers.motion.reset();
  claimer(event)();

  return true;
};

type Movers = { collection?: Element; controls?: Element; page?: Element };

// Rows step by focus, so j and k move without picking rows as a grid's arrow keys would, and cross
// from one list or section into the next.
const move = (target: Element, motion: MotionKey, { collection, controls, page }: Movers) => {
  const columns = target.closest(VIM_SELECTOR.columns);

  if (columns && moveAcrossColumns(columns, target, motion)) return true;

  if (controls && moveInControls(target, motion)) return true;

  if (moveThroughPane(target, motion)) return true;

  if (collection) {
    pressMotion(deepActiveElement, motion);

    return true;
  }

  return Boolean(page && scrollPage(page, motion));
};

const navigate = (event: KeyboardEvent, target: Element, readers: Readers) => {
  const claim = claimer(event);

  if (paneKey(event, target, readers) || tabKey(event, target, readers)) return;

  const owner = vimKeyOwner(target);

  if (owner?.matches(`${VIM_SELECTOR.scroll}, ${VIM_SELECTOR.scope}`)) return;

  const collection = owner?.matches(COLLECTION) ? owner : undefined;
  const controls = owner && isControlsPane(owner) ? owner : undefined;
  const row = target.closest(ROW_TARGET);
  const rows = row && (!owner || owner.contains(row)) ? row : undefined;
  const page = collection || controls || rows ? undefined : pageScroller(target);

  // Ahead of a tooltip, which would take this Esc only to close itself.
  if (event.key === 'Escape' && controls && leaveControls(target)) return claim();

  if (!collection && !controls && !rows && !page) return;

  const section = rows ? readers.section(event) : undefined;

  if (section) {
    readers.motion.reset();

    if (section === 'pending' || moveThroughPane(target, { motion: SECTIONS[section] })) claim();

    return;
  }

  const motion = readers.motion(event);

  if (motion === 'pending' || (motion && move(target, motion, { collection, controls, page })))
    claim();
};

// Where a real key press nobody has claimed goes. Autocomplete forwards the prompt's keys to its
// list as synthetic events; only real presses are motions, or typing g, j or k into a picker would
// move it instead.
const pressTarget = (event: KeyboardEvent) => {
  const [target] = event.composedPath();

  return event.isTrusted &&
    !event.defaultPrevented &&
    !event.isComposing &&
    target instanceof Element
    ? target
    : undefined;
};

// Editors with all their own Vim keys opt out, even from inside a shadow root, unless the nearest
// scope is one marked off, an area in such a view that moves as the page does, like Git beside Code.
const inVimScope = (event: KeyboardEvent) => {
  const scope = event
    .composedPath()
    .find(
      (node): node is Element => node instanceof Element && node.hasAttribute(VIM_ATTRIBUTE.scope),
    );

  return Boolean(scope && scope.getAttribute(VIM_ATTRIBUTE.scope) !== 'off');
};

// A view that owns its keys keeps them, apart from the pane keys out of a screen that takes every
// other key, like a device's, and H and L outside an editor's fields, which pick a tab or go back.
const scopeKey = (event: KeyboardEvent, target: Element, readers: Readers) =>
  target.matches(VIM_SELECTOR.scope)
    ? paneKey(event, target, readers)
    : !isEditable(target) && tabKey(event, target, readers);

// Reads a key, false for one that starts the readers over.
const readKey = (event: KeyboardEvent, target: Element, readers: Readers) => {
  if (inVimScope(event)) return scopeKey(event, target, readers);

  // A Vim box in normal mode, like the composer, moves between panes as a Neovim window does. Only
  // a picker's prompt, above its own tabs, picks one; elsewhere H and L are Vim's.
  if (isEditable(target))
    return Boolean(
      target.closest(VIM_NORMAL) &&
      (paneKey(event, target, readers) ||
        (target.closest(PROMPT_NORMAL) && tabKey(event, target, readers))),
    );

  navigate(event, target, readers);

  return true;
};

// Clicking, scrolling or focus leaving the pane a pane key landed in lifts the dim around it.
const lift = (event: Event) => liftPane(event.type === 'focusin' ? event.target : undefined);

/**
 * Vim keys while Vim mode is on: j, k, gg, G, { and } through a pane's rows across its lists and
 * sections, h, j, k and l across a row of controls, motions in menus, trees and a board's lanes,
 * scrolling on plain pages, and Ctrl+H/J/K/L between adjacent panes.
 */
export const useVimNavigation = () => {
  const enabled = useVimPreference();
  const [readMotion] = useState(createMotionReader);
  const [readPane] = useState(() => createKeyReader(PANE_ACTIONS, 2000));
  const [readSection] = useState(() => createKeyReader(SECTION_ACTIONS));
  const [readTab] = useState(() => createKeyReader(TAB_ACTIONS));

  const readers = { motion: readMotion, pane: readPane, section: readSection, tab: readTab };

  const reset = useEffectEvent(() => {
    readMotion.reset();
    readPane.reset();
    readSection.reset();
    readTab.reset();
  });

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const target = pressTarget(event);

    if (!enabled || !target) return;

    if (!readKey(event, target, readers)) reset();

    // Any other key, typed or acting in the pane, lifts the dim; a pane key moves it.
    if (paneKeyed !== event && !isModifierOnly(event)) liftPane();
  });

  // Capture runs before a widget's own type-to-select can take j, k or g.
  useEffect(() => {
    reset();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('focusin', reset);
    window.addEventListener('pointerdown', reset, true);
    window.addEventListener('blur', reset);

    // Only Vim's pane keys dim, so only then is there a dim to lift.
    if (enabled) {
      window.addEventListener('focusin', lift);
      window.addEventListener('pointerdown', lift, true);
      window.addEventListener('wheel', lift, { passive: true });
    }

    const unsubscribe = subscribeKeybindings(reset);

    return () => {
      unsubscribe();
      liftPane();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('focusin', reset);
      window.removeEventListener('pointerdown', reset, true);
      window.removeEventListener('focusin', lift);
      window.removeEventListener('pointerdown', lift, true);
      window.removeEventListener('wheel', lift);
      window.removeEventListener('blur', reset);
    };
  }, [enabled]);
};
