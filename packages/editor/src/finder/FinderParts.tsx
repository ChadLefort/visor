import type { CodeFolder, CodeSearchMode } from '@visor/shared/code/code';
import { IconButton, Input } from '@visor/ui/controls';
import { KeyHint } from '@visor/ui/keys/KeyHint';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { VimMode, type VimModeName } from '@visor/ui/vim/VimMode';
import { Search, X } from 'lucide-react';
import type { FC, KeyboardEvent, ReactNode, Ref } from 'react';
import { Dialog, Modal, ModalOverlay, Radio, RadioGroup, TextField } from 'react-aria-components';

import { FolderPicker } from '../tree/FolderPicker';

export type Picker = 'files' | 'grep';

export type GrepMode = Exclude<CodeSearchMode, 'files'>;

const GREP_MODES: readonly GrepMode[] = ['plain', 'regex', 'fuzzy'];

type FinderControlsProps = {
  picker: Picker;
  onPicker: (picker: Picker) => void;
  grep: GrepMode;
  onGrep: (mode: GrepMode) => void;
  folder?: string;
  folders?: CodeFolder[];
  onFolder: (folder: string) => void;
  /** Fuzzy has no exact text to replace. */
  fuzzyOff?: boolean;
  /** What narrows a grep. */
  children?: ReactNode;
};

export const FinderControls: FC<FinderControlsProps> = ({
  picker,
  onPicker,
  grep,
  onGrep,
  folder,
  folders,
  onFolder,
  fuzzyOff,
  children,
}) => (
  <div className="finder-header">
    <RadioGroup
      className="segmented"
      aria-label="Search by"
      orientation="horizontal"
      value={picker}
      onChange={(value) => onPicker(value === 'grep' ? 'grep' : 'files')}
    >
      <Radio className="segment" value="files">
        Files
      </Radio>
      <Radio className="segment" value="grep">
        Grep
      </Radio>
    </RadioGroup>
    {picker === 'grep' && (
      <RadioGroup
        className="segmented finder-match"
        aria-label="Match"
        orientation="horizontal"
        value={grep}
        onChange={(value) => onGrep(GREP_MODES.find((item) => item === value) ?? 'plain')}
      >
        <Radio className="segment" value="plain">
          Plain
        </Radio>
        <Radio className="segment" value="regex">
          Regex
        </Radio>
        <Radio className="segment" value="fuzzy" isDisabled={fuzzyOff}>
          Fuzzy
        </Radio>
      </RadioGroup>
    )}
    {picker === 'grep' && children}
    {folder && folders && <FolderPicker folders={folders} value={folder} onChange={onFolder} />}
    <IconButton label="Close" slot="close" className="finder-close">
      <X size={20} />
    </IconButton>
  </div>
);

type FinderPromptProps = {
  label: string;
  placeholder: string;
  count: string;
  mode?: VimModeName;
  inputRef?: Ref<HTMLInputElement>;
  onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => void;
};

// The search bar: the query, the result count and the Vim mode.
export const FinderPrompt: FC<FinderPromptProps> = ({
  label,
  placeholder,
  count,
  mode,
  inputRef,
  onKeyDownCapture,
}) => (
  <div
    className="finder-prompt field-ring"
    {...{ [VIM.mode]: mode }}
    onKeyDownCapture={onKeyDownCapture}
  >
    <TextField className="finder-search" aria-label={label}>
      <Search size={17} aria-hidden="true" />
      <Input
        noPasswordManager
        autoFocus
        ref={inputRef}
        spellCheck={false}
        placeholder={placeholder}
      />
    </TextField>
    <span className="finder-count" aria-live="polite">
      {count}
    </span>
    <VimMode mode={mode} />
  </div>
);

export const FinderKeys: FC<{ vim: boolean; replacing?: boolean }> = ({ vim, replacing }) => (
  <p className="finder-keys">
    <span>
      <kbd>{vim ? 'j k' : '↑ ↓'}</kbd> choose
    </span>
    {replacing && (
      <>
        <span>
          <KeyHint action="picker.toggle-match" /> keep or leave out
        </span>
        <span>
          <KeyHint action="picker.replace" /> replace
        </span>
      </>
    )}
    <span>
      <KeyHint action="picker.next" /> <KeyHint action="picker.previous" /> next, previous
    </span>
    <span>
      <KeyHint action="picker.preview-down" /> <KeyHint action="picker.preview-up" /> scroll preview
    </span>
    <span>
      <kbd>↵</kbd> open
    </span>
    <span>
      <kbd>esc</kbd> {vim ? 'normal mode, then close' : 'close'}
    </span>
  </p>
);

type FinderOverlayProps = {
  label: string;
  /** The finder's own sizes, like `finder finder-compact`. */
  className?: string;
  isOpen?: boolean;
  onClose: () => void;
  children: ReactNode;
};

/** A finder's window over the page, which Esc or a click outside closes. */
export const FinderOverlay: FC<FinderOverlayProps> = ({
  label,
  className = 'finder',
  isOpen = true,
  onClose,
  children,
}) => (
  <ModalOverlay
    className="finder-overlay"
    isOpen={isOpen}
    isDismissable
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <Modal className={className}>
      <Dialog className="finder-dialog" aria-label={label}>
        {children}
      </Dialog>
    </Modal>
  </ModalOverlay>
);
