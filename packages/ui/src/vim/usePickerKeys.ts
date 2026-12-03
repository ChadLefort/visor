import type { KeyAction } from '@visor/shared/navigation/keybindings';
import { objectKeys } from '@visor/shared/object-keys';
import type { FocusEvent, KeyboardEvent } from 'react';

import { keepDeleteKeys } from '../controls/autocomplete-keys';
import { matchesAction } from '../keys/keymap';
import { deepActiveElement, pressMotion } from './keys';
import { useVimPreference } from './preference';
import { focusPane, isPaneLanding } from './regions';
import { promptKeyName, usePromptInput } from './usePromptInput';
import type { PromptOutcome } from './usePromptInput';

const PICKER_KEYS = [
  'picker.next',
  'picker.previous',
  'picker.close',
  'picker.preview-down',
  'picker.preview-up',
] as const;

export type PickerExtras = Partial<Record<KeyAction, () => void>>;

const RESULT_MOTIONS = new Map<string, 'down' | 'first' | 'last'>([
  ['ArrowDown', 'down'],
  ['Home', 'first'],
  ['End', 'last'],
]);

export const intoResultsPane = (rows: string) => (event: KeyboardEvent<HTMLInputElement>) => {
  const motion = RESULT_MOTIONS.get(event.key);

  if (!motion || (motion !== 'down' && event.nativeEvent.isTrusted)) return;

  if (!deepActiveElement()?.closest(rows)) {
    if (!focusPane(event.currentTarget, 'down')) return;

    event.preventDefault();

    if (motion === 'down') return;
  }

  pressMotion(deepActiveElement, { motion });
};

type PickerKeysOptions = {
  onClose: () => void;
  onScroll?: (direction: 1 | -1) => void;
  extras?: PickerExtras;
  results?: () => HTMLInputElement | null;
};

type Claim = () => void;

const extraKey = (event: KeyboardEvent<HTMLElement>, claim: Claim, extras?: PickerExtras) => {
  if (!extras) return false;

  const extra = objectKeys(extras).find(
    (candidate) => extras[candidate] && matchesAction(event, candidate),
  );

  if (!extra) return false;

  claim();
  extras[extra]?.();

  return true;
};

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
    ) {
      return;
    }

    const claim = () => {
      event.preventDefault();
      event.stopPropagation();
    };

    if (pickerKey(event, input, claim, options) || event.metaKey) return;

    keepDeleteKeys(event);

    const key = promptKeyName(event);

    if (!vim || !key) return;

    const toggle = options.extras?.['picker.toggle-match'];
    const quiet = prompt.current.mode === 'normal' && !prompt.current.pending;

    if (key === ' ' && toggle && quiet) {
      claim();
      toggle();

      return;
    }

    edit(input, key, claim, (outcome) => onOutcome(outcome, input));
  };

  const onFocusCapture = (event: FocusEvent<HTMLElement>) => {
    const input = event.target;

    if (!vim || !(input instanceof HTMLInputElement) || !isPaneLanding(input)) return;

    const cursor = Math.max(0, (input.selectionStart ?? input.value.length) - 1);

    show(input, { text: input.value, cursor, mode: 'normal', pending: '' });
  };

  return { mode: vim ? mode : undefined, onKeyDownCapture, onFocusCapture };
};
