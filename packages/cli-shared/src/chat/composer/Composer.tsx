import type { SyntaxStyle, TextareaRenderable } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { useChat } from '../screen/store';
import type { SuggestionSources } from '../suggestions/suggestions';
import { SuggestMenu } from '../suggestions/SuggestMenu';
import { cursorIndex } from './draft-edits';
import type { StatusPart } from './status-parts';
import { StatusLine } from './StatusLine';
import { useComposerKeys } from './useComposerKeys';
import { useDraftColors } from './useDraftColors';

type ComposerProps = {
  draftKey: string;
  placeholder: string;
  parts: readonly StatusPart[];
  sources: SuggestionSources;
  replies?: readonly string[];
  blank?: boolean;
  width: number;
  tall: boolean;
  onSend: (text: string, files: FileMention[]) => boolean | void;
  onEscape: () => void;
  onUp: () => void;
};

const NO_FILES: readonly FileMention[] = [];

const ROOMY_LINES = 3;
const MAX_LINES = 6;

type MessageBoxProps = {
  box: RefObject<TextareaRenderable | null>;
  text: string;
  placeholder: string;
  focused: boolean;
  writing: boolean;
  shell: boolean;
  lines: number;
  onText: (text: string) => void;
  onCursor: (index: number) => void;
  syntaxStyle: SyntaxStyle;
};

const MessageBox = ({
  box,
  text,
  placeholder,
  focused,
  writing,
  shell,
  lines,
  onText,
  onCursor,
  syntaxStyle,
}: MessageBoxProps) => {
  const hex = useHex();
  const color = shell ? hex.purple : hex.text;

  useEffect(() => {
    if (!box.current || box.current.plainText === text) return;

    box.current.setText(text);
    box.current.gotoBufferEnd();
  }, [box, text]);

  useEffect(() => {
    box.current?.gotoBufferEnd();
  }, [box]);

  const readCursor = () => {
    const current = box.current;

    if (current) onCursor(cursorIndex(current));
  };

  return (
    <textarea
      ref={box}
      focused={focused}
      initialValue={text}
      syntaxStyle={syntaxStyle}
      placeholder={placeholder}
      placeholderColor={hex.muted}
      backgroundColor={hex.panel}
      focusedBackgroundColor={hex.panel}
      textColor={color}
      focusedTextColor={color}
      cursorColor={shell ? hex.purple : hex.primary}
      cursorStyle={{ style: writing ? 'line' : 'block', blinking: writing }}
      wrapMode="word"
      minHeight={lines}
      maxHeight={MAX_LINES}
      keyBindings={[
        { name: 'return', shift: true, action: 'newline' },
        { name: 'linefeed', action: 'newline' },
      ]}
      onContentChange={() => {
        onText(box.current?.plainText ?? '');
        readCursor();
      }}
      onCursorChange={readCursor}
    />
  );
};

const boxLook = (hex: CliColors, mode: string, shell: boolean) => {
  if (shell) return { label: 'bash', color: hex.purple, edge: hex.purple };

  return mode === 'insert'
    ? { label: 'INSERT', color: hex.success, edge: hex.primary }
    : { label: 'NORMAL', color: hex.blue, edge: hex.blue };
};

export const Composer = ({
  draftKey,
  placeholder,
  parts,
  sources,
  replies = [],
  blank = false,
  width,
  tall,
  onSend,
  onEscape,
  onUp,
}: ComposerProps) => {
  const hex = useHex();
  const box = useRef<TextareaRenderable>(null);
  const [cursor, setCursor] = useState(0);
  const text = useChat((state) => state.drafts[draftKey] ?? '');
  const mode = useChat((state) => state.mode);
  const focused = useChat((state) => state.pane === 'composer' && !state.overlay && !state.leader);
  const draft = useChat((state) => state.draft);
  const files = useChat((state) => state.files[draftKey]) ?? NO_FILES;
  const write = useChat((state) => state.write);
  const shell = text.startsWith('!');
  const { label, color, edge } = boxLook(hex, mode, shell);
  const syntaxStyle = useDraftColors({ box, text, sources, files });

  const { items, selected, pick, send } = useComposerKeys({
    box,
    draftKey,
    text,
    cursor,
    sources,
    replies,
    blank,
    onSend,
    onEscape,
    onUp,
  });

  return (
    <box flexDirection="column" flexShrink={0}>
      {items.length > 0 && focused && (
        <SuggestMenu items={items} selected={selected} onPick={pick} />
      )}
      <box
        flexDirection="column"
        borderStyle="rounded"
        borderColor={focused ? edge : hex.border}
        paddingX={1}
        gap={tall ? 1 : 0}
        onMouseUp={press(write)}
      >
        <MessageBox
          key={draftKey}
          box={box}
          text={text}
          placeholder={placeholder}
          focused={focused}
          writing={mode === 'insert'}
          shell={shell}
          lines={tall ? ROOMY_LINES : 1}
          onText={(typed) => draft(draftKey, typed)}
          onCursor={setCursor}
          syntaxStyle={syntaxStyle}
        />
        <StatusLine
          parts={parts}
          width={width - 4}
          badge={{ label, color: focused ? color : hex.muted }}
          sendable={blank || text.trim() !== ''}
          onSend={send}
        />
      </box>
    </box>
  );
};
