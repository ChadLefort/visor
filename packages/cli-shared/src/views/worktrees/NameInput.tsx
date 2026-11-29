import { Header } from '@visor/cli-shared/components/Header';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { useInputLock } from '@visor/cli-shared/hooks/useInputLock';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useRef, useState } from 'react';

import { getNameInputAction } from './name-input-logic';
import type { NameInputMode } from './name-input-logic';

export type NameInputProps = {
  defaultName: string;
  onSubmit: (value: string) => void;
  onBack: () => void;
  title?: string;
};

type NameInputKeyboardOptions = {
  mode: NameInputMode;
  value: string;
  defaultName: string;
  onSubmit: (value: string) => void;
  onBack: () => void;
  setMode: (mode: NameInputMode) => void;
  setValue: React.Dispatch<React.SetStateAction<string>>;
  lastKeyRef: React.RefObject<string>;
};

const resetLastKey = (lastKeyRef: React.RefObject<string>) => {
  lastKeyRef.current = '';
};

// Keyboard action dispatch is clearer inline than split across handlers.
// fallow-ignore-next-line complexity
const runNameInputAction = (
  action: ReturnType<typeof getNameInputAction>,
  options: NameInputKeyboardOptions,
) => {
  if (action.type === 'set-mode') {
    options.setMode(action.mode);

    return resetLastKey(options.lastKeyRef);
  }

  if (action.type === 'submit') {
    options.onSubmit(options.value || options.defaultName);

    return resetLastKey(options.lastKeyRef);
  }

  if (action.type === 'clear') {
    options.setValue('');

    return resetLastKey(options.lastKeyRef);
  }

  if (action.type === 'record-delete') {
    options.lastKeyRef.current = 'd';

    return;
  }

  if (action.type === 'back') {
    options.onBack();

    return resetLastKey(options.lastKeyRef);
  }

  if (action.type === 'reset-last-key') resetLastKey(options.lastKeyRef);
};

const useNameInputKeyboard = (options: NameInputKeyboardOptions) => {
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    const action = getNameInputAction(options.mode, event.name, options.lastKeyRef.current ?? '');

    runNameInputAction(action, options);
  });
};

const NameInputHints = ({ insertMode }: { insertMode: boolean }) =>
  insertMode ? (
    <KeyHint
      hints={[
        { key: 'esc', label: 'Normal mode' },
        { key: 'enter', label: 'Confirm' },
      ]}
    />
  ) : (
    <KeyHint
      hints={[
        { key: 'i', label: 'Edit' },
        { key: 'dd', label: 'Clear' },
        { key: 'enter', label: 'Confirm' },
        { key: 'h', label: 'Back' },
      ]}
    />
  );

export const NameInput = ({
  defaultName,
  onSubmit,
  onBack,
  title = 'Enter new branch/worktree name:',
}: NameInputProps) => {
  const hex = useHex();

  const [mode, setMode] = useState<NameInputMode>('insert');
  const [value, setValue] = useState(defaultName);
  const lastKeyRef = useRef('');
  const isInsert = mode === 'insert';

  useInputLock(isInsert);

  useNameInputKeyboard({
    mode,
    value,
    defaultName,
    onSubmit,
    onBack,
    setMode,
    setValue,
    lastKeyRef,
  });

  return (
    <box flexDirection="column" gap={1}>
      <Header icon={null} title={title} />
      <box flexDirection="row" gap={1}>
        <text fg={hex.primary}>{icons.worktree}</text>
        <input
          focused={isInsert}
          value={value}
          placeholder={defaultName}
          onInput={(nextValue) => setValue(nextValue)}
          width={60}
          textColor={hex.text}
          backgroundColor={hex.inputBg}
          cursorColor={hex.primary}
        />
      </box>
      <NameInputHints insertMode={isInsert} />
    </box>
  );
};
