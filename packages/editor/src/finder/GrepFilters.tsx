import type { CodeGrepOptions } from '@visor/shared/code/code';
import { Input, ToggleIconButton } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { pressMotion } from '@visor/ui/vim/keys';
import { usePickerKeys } from '@visor/ui/vim/usePickerKeys';
import type { PickerExtras } from '@visor/ui/vim/usePickerKeys';
import { VimMode } from '@visor/ui/vim/VimMode';
/* oxlint-disable react-doctor/only-export-components -- The keys for these filters sit beside them. */
import { CaseSensitive, FolderSearch, Replace as ReplaceIcon, WholeWord } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { FC, ReactNode } from 'react';
import { FieldInputContext, TextField } from 'react-aria-components';

import type { GrepMode } from './FinderParts';
import type { Row } from './FinderResults';
import type { Replace } from './useReplace';

export type GrepChoices = Pick<CodeGrepOptions, 'matchCase' | 'wholeWord' | 'paths'>;

type GrepKeys = {
  grep?: GrepMode;
  choices: GrepChoices;
  onChoices: (choices: GrepChoices) => void;
  replace?: Replace;
  active?: Row;
  results: () => HTMLInputElement | null;
};

export const grepKeys = ({ grep, choices, onChoices, replace, active, results }: GrepKeys) => {
  const extras: PickerExtras = {};

  if (grep && grep !== 'fuzzy') {
    extras['picker.match-case'] = () => onChoices({ ...choices, matchCase: !choices.matchCase });
    extras['picker.whole-word'] = () => onChoices({ ...choices, wholeWord: !choices.wholeWord });
  }

  if (replace) {
    extras['picker.replace'] = replace.request;
    extras['picker.undo-replace'] = replace.undoLast;
    extras['picker.toggle-match'] = () => {
      if (active) replace.toggle(active.id);

      pressMotion(results, { motion: 'down' });
    };
  }

  return extras;
};

export type FinderFieldShared = {
  results: () => HTMLInputElement | null;
  onClose: () => void;
  onScroll: (direction: 1 | -1) => void;
  extras: PickerExtras;
};

type FinderFieldProps = FinderFieldShared & {
  className: string;
  label: string;
  placeholder: string;
  icon: LucideIcon;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  children?: ReactNode;
};

// A field beside the search one. Its keys are the picker's, with its own Vim mode, and it isn't the
// search box Autocomplete would otherwise take any field in it to be.
export const FinderField: FC<FinderFieldProps> = ({
  className,
  label,
  placeholder,
  icon: Icon,
  value,
  onChange,
  onEnter,
  children,
  ...keys
}) => {
  const { mode, onKeyDownCapture } = usePickerKeys(keys);

  return (
    <FieldInputContext.Provider value={null}>
      <div
        className={className}
        {...{ [VIM.mode]: mode }}
        onKeyDownCapture={(event) => {
          // Before Vim's keys, which would take it for sending a message.
          if (event.key === 'Enter' && onEnter && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            event.stopPropagation();
            onEnter();
          } else onKeyDownCapture(event);
        }}
      >
        <TextField
          className="finder-search"
          aria-label={label}
          value={value}
          onChange={onChange}
          // React Aria keeps every key here by default, and Esc and Tab belong to the dialog.
          onKeyDown={(event) => event.continuePropagation()}
        >
          <Icon size={17} aria-hidden="true" />
          <Input noPasswordManager spellCheck={false} placeholder={placeholder} />
        </TextField>
        {children}
        <VimMode mode={mode} />
      </div>
    </FieldInputContext.Provider>
  );
};

/**
 * React Aria takes focus to the search field whenever a row is highlighted, which would pull it out
 * of the fields beside it as results arrive. So it doesn't hear of that while one of them has focus.
 */
export const useKeepFieldFocus = () => {
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = list.current;

    const keep = (event: FocusEvent) => {
      const field = document.activeElement;

      if (!event.isTrusted && field?.matches('input:not([aria-autocomplete]), button')) {
        event.stopPropagation();
      }
    };

    element?.addEventListener('focusin', keep, true);

    return () => element?.removeEventListener('focusin', keep, true);
  }, []);

  return list;
};

type GrepFiltersProps = FinderFieldShared & {
  grep: GrepMode;
  choices: GrepChoices;
  onChoices: (choices: GrepChoices) => void;
  replacing: boolean;
  onReplacing?: (replacing: boolean) => void;
};

export const GrepFilters: FC<GrepFiltersProps> = ({
  grep,
  choices,
  onChoices,
  replacing,
  onReplacing,
  ...keys
}) => (
  <>
    {grep !== 'fuzzy' && (
      <>
        <ToggleIconButton
          label="Match case"
          className="finder-choice"
          isSelected={Boolean(choices.matchCase)}
          onChange={(matchCase) => onChoices({ ...choices, matchCase })}
        >
          <CaseSensitive size={18} aria-hidden="true" />
        </ToggleIconButton>
        <ToggleIconButton
          label="Whole word"
          className="finder-choice"
          isSelected={Boolean(choices.wholeWord)}
          onChange={(wholeWord) => onChoices({ ...choices, wholeWord })}
        >
          <WholeWord size={18} aria-hidden="true" />
        </ToggleIconButton>
      </>
    )}
    {onReplacing && (
      <ToggleIconButton
        label="Replace"
        className="finder-choice"
        isSelected={replacing}
        onChange={onReplacing}
      >
        <ReplaceIcon size={18} aria-hidden="true" />
      </ToggleIconButton>
    )}
    <FinderField
      className="finder-paths"
      label="Only in these paths"
      placeholder="src/**, !*.test.ts"
      icon={FolderSearch}
      value={choices.paths ?? ''}
      onChange={(paths) => onChoices({ ...choices, paths })}
      {...keys}
    />
  </>
);
