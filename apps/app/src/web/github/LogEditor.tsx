// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- This module is the lazy chunk, loaded by LogView.
import { Compartment, EditorState } from '@codemirror/state';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- This module is the lazy chunk, loaded by LogView.
import { EditorView, lineNumbers } from '@codemirror/view';
import type * as React from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

import { logDecorations, logDocument } from './log-editor';
import './log-editor.css';

const EXTENSIONS = [
  EditorState.readOnly.of(true),
  EditorView.editable.of(false),
  EditorView.contentAttributes.of({
    tabindex: '0',
    role: 'textbox',
    'aria-label': 'Job log',
    'aria-readonly': 'true',
    'aria-multiline': 'true',
  }),
  lineNumbers(),
  logDecorations,
];

// CodeMirror draws only the lines near the screen, so a step with tens of thousands of lines
// stays light. It grows to the log's full height, leaving the step list as the one scroller.
export const LogEditor: React.FC<{ text: string; wrap?: boolean }> = ({ text, wrap = true }) => {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [wrapping] = useState(() => new Compartment());

  useLayoutEffect(() => {
    if (!host.current) return;

    const editor = new EditorView({
      parent: host.current,
      extensions: [...EXTENSIONS, wrapping.of([])],
    });

    view.current = editor;

    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [wrapping]);

  useLayoutEffect(() => {
    view.current?.dispatch({
      effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []),
    });
  }, [wrap, wrapping]);

  useLayoutEffect(() => {
    const editor = view.current;

    editor?.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: logDocument(text) },
    });
  }, [text]);

  return <div className="checks-log log-editor" data-wrap={wrap} ref={host} />;
};
