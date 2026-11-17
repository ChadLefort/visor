import {
  type Chord,
  definition,
  type KeyAction,
  keyActions,
  parseSequence,
} from '@visor/shared/keybindings';
import { available, type Command } from '@visor/ui/commands/registry';
import {
  chordMatches,
  createKeyReader,
  isMac,
  isModifierOnly,
  type KeyPress,
  keysFor,
  subscribeKeybindings,
} from '@visor/ui/keys/keymap';
import { runMappedLeader, startsMappedLeader } from '@visor/ui/keys/vim-leader';
import { KEY_OVERLAY, VIM_ATTRIBUTE, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { isEditable } from '@visor/ui/vim/keys';
import { useVimPreference } from '@visor/ui/vim/preference';
import { liftPane } from '@visor/ui/vim/regions';
import { useEffect, useEffectEvent, useState } from 'react';

export const LEADER = keyActions().filter((action) => definition(action).group === 'leader');

export const leaderCommand = (action: KeyAction, commands: readonly Command[]) => {
  const target = definition(action).runs;

  return commands.find(
    (command) => command.leader === action || (target && command.keys === target),
  );
};

// Code has its own keys where other pages have these, like Space t for tests and Space w for splits.
export const offered = (action: KeyAction, commands: readonly Command[]) => {
  if (
    definition(action).page === 'outside-code' &&
    commands.some(({ leader }) => leader === 'leader.code-terminal')
  )
    return false;

  return (
    action === 'leader.back' ||
    action === 'leader.forward' ||
    Boolean(leaderCommand(action, commands))
  );
};

// Buttons and links keep Enter; selection controls and options still need their native Space behavior.
const SPACE_CONTROL =
  '[role="checkbox"], input[type="checkbox"], [role="radio"], input[type="radio"], [role="switch"], [role="slider"], [role="option"]';

// A leader key lifts the dim a pane key left, and Space w lands again.
const run = (action: KeyAction) => {
  liftPane();

  if (action === 'leader.back') return history.back();

  if (action === 'leader.forward') return history.forward();

  return leaderCommand(action, available())?.run();
};

// A screen that takes every key itself, like a device's, types them all.
const ignored = (event: KeyboardEvent, target: EventTarget | undefined) =>
  !(target instanceof Element) ||
  isEditable(target) ||
  target.matches(VIM_SELECTOR.scope) ||
  Boolean(target.closest(KEY_OVERLAY)) ||
  (event.key === ' ' && Boolean(target.closest(SPACE_CONTROL)));

// Visual mode keeps Space for the selection, apart from the file editor's leader keys and the
// owner's own Space mappings in the composer.
const visualTakesLeader = (field: Element, target: Element, pressed: readonly KeyPress[]) =>
  field.matches(VIM_SELECTOR.fileEditor) ||
  (field.matches(VIM_SELECTOR.composer) && startsMappedLeader(pressed, target));

// Only the editing surface itself. The nearest field decides, so a search or comment box being
// typed in keeps its spaces inside a file in normal mode, and a Markdown box in a dialog keeps Space.
// A text field with its own Vim carries its mode itself.
const vimFieldOf = (target: Element) => {
  if (target.matches(`input${VIM_SELECTOR.editor}`)) return target;

  return target.matches('.cm-content, textarea') ? target.closest(VIM_SELECTOR.editor) : null;
};

const vimFieldTakesLeader = (target: Element, pressed: readonly KeyPress[]) => {
  const field = vimFieldOf(target);

  if (!field) return false;

  const mode = field.getAttribute(VIM_ATTRIBUTE.editor);

  const leaderMode =
    mode === 'normal' || (mode?.startsWith('visual') && visualTakesLeader(field, target, pressed));

  if (!leaderMode) return false;

  // In the middle of a command, like f or r, Space is what it's waiting for.
  if (target.closest(VIM_SELECTOR.pending)) return false;

  return !(
    field.matches(VIM_SELECTOR.markdownEditor) &&
    target.closest('[role="dialog"], [role="alertdialog"]')
  );
};

// Whatever the owner made the first of several keys, not only Space. A letter stays Vim's in a Vim
// field, like f finding a character, so `f f` only finds files outside one.
const startsLeader = (event: KeyboardEvent) =>
  !/^[a-z]$/i.test(event.key) &&
  LEADER.some((action) =>
    keysFor(action)
      .map(parseSequence)
      .some(
        (chords) =>
          chords && chords.length >= 2 && chordMatches(chords[0] as Chord, event, isMac()),
      ),
  );

// The composer's normal mode takes Space as the leader, as a Vim buffer does; its other keys stay
// Vim's, so f there still finds a character.
const composerLeader = (
  event: KeyboardEvent,
  target: EventTarget | undefined,
  pending: readonly KeyPress[] | undefined,
) =>
  target instanceof Element &&
  vimFieldTakesLeader(target, [...(pending ?? []), event]) &&
  (Boolean(pending) ||
    startsLeader(event) ||
    (event.ctrlKey && Boolean(target.closest(VIM_SELECTOR.composer))));

/**
 * LazyVim's leader keys while Vim mode is on: Space and a key runs one of the app's shortcuts,
 * Ctrl+O and Ctrl+I go back and forward, and i focuses the message box; H and L are Vim
 * navigation's, which picks a tab or goes back and forward. Only outside text fields and dialogs,
 * so a typed space stays one, and in the composer's normal mode. Returns the keys a binding
 * started with, which waits for the next key like which-key until Escape, a click or a key that
 * finishes nothing.
 */
export const useLeaderKeys = () => {
  const enabled = useVimPreference();

  // Only what's on offer, so a key the owner gave two pages runs the one that's showing.
  const [read] = useState(() =>
    createKeyReader(() => LEADER.filter((action) => offered(action, available())), Infinity),
  );

  const [pending, setPending] = useState<readonly KeyPress[]>();

  if (!enabled && pending) setPending(undefined);

  const cancel = useEffectEvent(() => {
    read.reset();
    setPending(undefined);
  });

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!enabled) return cancel();

    if (
      !event.isTrusted ||
      event.repeat ||
      event.defaultPrevented ||
      event.isComposing ||
      isModifierOnly(event)
    )
      return;

    const [target] = event.composedPath();

    if (!composerLeader(event, target, pending) && ignored(event, target)) return cancel();

    if (runMappedLeader([...(pending ?? []), event], target)) {
      liftPane();
      event.preventDefault();
      event.stopPropagation();
      cancel();

      return;
    }

    const action = read(event);

    // Escape only closes the popup, so it doesn't also close what's behind it.
    if (action || (pending && event.key === 'Escape')) {
      event.preventDefault();
      event.stopPropagation();
    }

    if (pending && event.key === 'Escape') liftPane();

    setPending(action === 'pending' ? read.presses() : undefined);

    if (action && action !== 'pending') run(action);
  });

  // Capture runs first, so Space starts a leader key before the page scrolls, and this goes before
  // Vim navigation's, so Space g isn't read as the start of g g.
  useEffect(() => {
    read.reset();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', cancel, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('focusin', cancel);

    const unsubscribe = subscribeKeybindings(cancel);

    return () => {
      unsubscribe();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', cancel, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('focusin', cancel);
    };
  }, [enabled, read]);

  return enabled ? pending : undefined;
};
