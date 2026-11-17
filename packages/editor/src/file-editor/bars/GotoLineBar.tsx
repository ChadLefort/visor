import { EditorView } from '@codemirror/view';
import { IconButton, Input } from '@visor/ui/controls';
import { Hash, X } from 'lucide-react';
import { type FC, type KeyboardEvent, useState, useSyncExternalStore } from 'react';
import { Button, TextField } from 'react-aria-components';

import { cursorPlace } from '../status';
import { lineTarget, showGotoLine } from './goto-line';
import { type EditorStateSource, focusOnOpen } from './react-bar';

type GotoLineBarProps = { view: EditorView; source: EditorStateSource };

const close = (view: EditorView) => {
  view.dispatch({ effects: showGotoLine.of(false) });
  view.focus();
};

/** Go to line, as the find bar is drawn, in place of CodeMirror's dialog. */
export const GotoLineBar: FC<GotoLineBarProps> = ({ view, source }) => {
  const state = useSyncExternalStore(source.subscribe, source.current);
  const { doc } = state;
  const current = cursorPlace(state).line;
  const [text, setText] = useState(String(current));
  const target = lineTarget(text, doc, current);

  const go = () => {
    if (!target) return;

    const line = doc.line(target.line);
    const anchor = line.from + Math.min(target.column - 1, line.length);

    view.dispatch({
      selection: { anchor },
      effects: [showGotoLine.of(false), EditorView.scrollIntoView(anchor, { y: 'center' })],
    });
    view.focus();
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close(view);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go();
    }
  };

  return (
    <div className="finder-prompt field-ring">
      <TextField
        className="finder-search"
        aria-label="Go to line"
        value={text}
        onChange={setText}
        onKeyDown={keys}
      >
        <Hash size={17} aria-hidden="true" />
        <Input
          noPasswordManager
          ref={focusOnOpen}
          spellCheck={false}
          inputMode="numeric"
          placeholder="Line, line:column, +lines or a percent"
        />
      </TextField>
      <span className="finder-count" aria-live="polite">
        Line {current} of {doc.lines}
      </span>
      <Button className="button button-primary" isDisabled={!target} onPress={go}>
        Go
      </Button>
      <IconButton label="Close go to line" onPress={() => close(view)}>
        <X size={18} />
      </IconButton>
    </div>
  );
};
