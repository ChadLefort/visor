import type { PasteEvent, SyntaxStyle, TextareaRenderable } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useEffect } from 'react';
import type { RefObject } from 'react';

import { cursorIndex } from './draft-edits';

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
  onPaste: (event: PasteEvent) => void;
  syntaxStyle: SyntaxStyle;
};

const useShownText = (box: MessageBoxProps['box'], text: string) => {
  useEffect(() => {
    if (!box.current || box.current.plainText === text) return;

    box.current.setText(text);
    box.current.gotoBufferEnd();
  }, [box, text]);

  useEffect(() => {
    box.current?.gotoBufferEnd();
  }, [box]);
};

export const MessageBox = ({
  box,
  text,
  placeholder,
  focused,
  writing,
  shell,
  lines,
  onText,
  onCursor,
  onPaste,
  syntaxStyle,
}: MessageBoxProps) => {
  const hex = useHex();
  const color = shell ? hex.purple : hex.text;

  useShownText(box, text);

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
        { name: 'z', ctrl: true, action: 'undo' },
      ]}
      onContentChange={() => {
        onText(box.current?.plainText ?? '');
        readCursor();
      }}
      onCursorChange={readCursor}
      onPaste={onPaste}
    />
  );
};
