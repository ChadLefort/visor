import type { CodeDirectory, CodeSearchMode } from '@visor/shared/code/code';
import { IconButton, Input, Modal, Segment } from '@visor/ui/controls/controls';
import { KeyHint } from '@visor/ui/keys/KeyHint';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { VimModeName } from '@visor/ui/vim/vim-modes';
import { VimMode } from '@visor/ui/vim/VimMode';
import { Search, X } from 'lucide-react';
import type { FC, KeyboardEvent, ReactNode, Ref } from 'react';
import { Dialog, ModalOverlay, RadioGroup, TextField } from 'react-aria-components';

import { DirectoryPicker } from '../tree/DirectoryPicker';

export type Picker = 'files' | 'grep';

export type GrepMode = Exclude<CodeSearchMode, 'files'>;

const GREP_MODES: readonly GrepMode[] = ['plain', 'regex', 'fuzzy'];

type FinderControlsProps = {
  picker: Picker;
  onPicker: (picker: Picker) => void;
  grep: GrepMode;
  onGrep: (mode: GrepMode) => void;
  directory?: string;
  directories?: CodeDirectory[];
  onDirectory: (directory: string) => void;
  fuzzyOff?: boolean;
  children?: ReactNode;
};

export const FinderControls: FC<FinderControlsProps> = ({
  picker,
  onPicker,
  grep,
  onGrep,
  directory,
  directories,
  onDirectory,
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
      <Segment value="files">Files</Segment>
      <Segment value="grep">Grep</Segment>
    </RadioGroup>
    {picker === 'grep' && (
      <RadioGroup
        className="segmented finder-match"
        aria-label="Match"
        orientation="horizontal"
        value={grep}
        onChange={(value) => onGrep(GREP_MODES.find((item) => item === value) ?? 'plain')}
      >
        <Segment value="plain">Plain</Segment>
        <Segment value="regex">Regex</Segment>
        <Segment value="fuzzy" isDisabled={fuzzyOff}>
          Fuzzy
        </Segment>
      </RadioGroup>
    )}
    {picker === 'grep' && children}
    {directory && directories && (
      <DirectoryPicker directories={directories} value={directory} onChange={onDirectory} />
    )}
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
  className?: string;
  isOpen?: boolean;
  onClose: () => void;
  children: ReactNode;
};

export const FinderOverlay: FC<FinderOverlayProps> = ({
  label,
  className = 'finder',
  isOpen = true,
  onClose,
  children,
}) => (
  <ModalOverlay
    className="finder-overlay dialog-overlay"
    isOpen={isOpen}
    isDismissable
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <Modal className={`${className} dialog-modal`}>
      <Dialog className="finder-dialog" aria-label={label}>
        {children}
      </Dialog>
    </Modal>
  </ModalOverlay>
);
