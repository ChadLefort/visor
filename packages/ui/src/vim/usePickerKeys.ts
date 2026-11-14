import type { KeyAction } from '@visor/shared/keybindings';
import type { FocusEvent, KeyboardEvent } from 'react';

import { keepDeleteKeys } from '../autocomplete-keys';
import { matchesAction } from '../keys/keymap';
import { pressMotion } from './keys';
import { useVimPreference } from './preference';
import { isPaneLanding } from './regions';
import { promptKeyName, type PromptOutcome, usePromptInput } from './usePromptInput';

const PICKER_KEYS = [
  'picker.next',
  'picker.previous',
  'picker.close',
  'picker.preview-down',
  'picker.preview-up',
] as const;

export type PickerExtras = Partial<Record<KeyAction, () => void>>;

type PickerKeysOptions = {
  onClose: () => void;
  /** Ctrl+D and Ctrl+U scroll a preview by half a page. */
  onScroll?: (direction: 1 | -1) => void;
  extras?: PickerExtras;
  /** The search field whose results these keys move through, if this is another field beside it. */
  results?: () => HTMLInputElement | null;
};

type Claim = () => void;

const extraKey = (event: KeyboardEvent<HTMLElement>, claim: Claim, extras?: PickerExtras) => {
  const extra = (Object.keys(extras ?? {}) as KeyAction[]).find(
    (candidate) => extras?.[candidate] && matchesAction(event, candidate),
  );

  if (!extra) return false;

  claim();
  extras?.[extra]?.();

  return true;
};

// The search field's arrows are the list's, and a field beside it passes them along.
const arrowKey = (
  event: KeyboardEvent<HTMLElement>,
  claim: Claim,
  results: PickerKeysOptions['results'],
) => {
  const arrow = { ArrowDown: 'down', ArrowUp: 'up' }[event.key];

  if (!results || (arrow !== 'down' && arrow !== 'up')) return false;

  claim();
  pressMotion(results, { motion: arrow });

  return true;
};

// Whether a picker key (Ctrl+N, P, J, K, C, D and U by default) moved, closed or scrolled it.
const pickerKey = (
  event: KeyboardEvent<HTMLElement>,
  input: HTMLInputElement,
  claim: Claim,
  { onClose, onScroll, extras, results }: PickerKeysOptions,
) => {
  if (extraKey(event, claim, extras) || arrowKey(event, claim, results)) return true;

  const action = PICKER_KEYS.find((candidate) => matchesAction(event, candidate));

  switch (action) {
    case 'picker.next':
    case 'picker.previous':
      claim();
      pressMotion(() => results?.() ?? input, {
        motion: action === 'picker.next' ? 'down' : 'up',
      });

      return true;
    case 'picker.close':
      claim();
      onClose();

      return true;
    case 'picker.preview-down':
    case 'picker.preview-up':
      if (!onScroll) return false;

      claim();
      onScroll(action === 'picker.preview-down' ? 1 : -1);

      return true;
    default:
      return false;
  }
};

/**
 * Telescope's prompt keys for a picker built on Autocomplete, as the keymap binds them: Ctrl+N/P
 * and Ctrl+J/K move and Ctrl+C closes by default. With Vim mode on, Esc enters normal mode, where
 * a few motions and operators edit the prompt, while j, k, gg and G move through the results,
 * Enter opens one, and Esc or q closes.
 */
export const usePickerKeys = (options: PickerKeysOptions) => {
  const vim = useVimPreference();
  const { mode, prompt, show, edit } = usePromptInput('picker');

  const onOutcome = (outcome: PromptOutcome, input: HTMLInputElement) => {
    if (outcome.kind === 'close') {
      options.onClose();

      return;
    }

    pressMotion(() => options.results?.() ?? input, outcome);
  };

  // Capture runs before Autocomplete, which would pass Esc on and close the dialog. The arrows the
  // motions play go straight through to Autocomplete.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLElement>) => {
    const input = event.target;

    if (
      !(input instanceof HTMLInputElement) ||
      !event.nativeEvent.isTrusted ||
      event.nativeEvent.isComposing
    )
      return;

    const claim = () => {
      event.preventDefault();
      event.stopPropagation();
    };

    if (pickerKey(event, input, claim, options) || event.metaKey) return;

    keepDeleteKeys(event);

    const key = promptKeyName(event);

    if (!vim || !key) return;

    // As Space ticks a box anywhere else, with nothing typed before it.
    const toggle = options.extras?.['picker.toggle-match'];
    const quiet = prompt.current.mode === 'normal' && !prompt.current.pending;

    if (key === ' ' && toggle && quiet) {
      claim();
      toggle();

      return;
    }

    edit(input, key, claim, (outcome) => onOutcome(outcome, input));
  };

  // A pane key landing on the prompt starts it in normal mode, as a Vim box's does.
  const onFocusCapture = (event: FocusEvent<HTMLElement>) => {
    const input = event.target;

    if (!vim || !(input instanceof HTMLInputElement) || !isPaneLanding(input)) return;

    const cursor = Math.max(0, (input.selectionStart ?? input.value.length) - 1);

    show(input, { text: input.value, cursor, mode: 'normal', pending: '' });
  };

  return { mode: vim ? mode : undefined, onKeyDownCapture, onFocusCapture };
};
