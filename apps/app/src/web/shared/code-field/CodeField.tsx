// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- This module is the lazy chunk, loaded by LazyCodeField.
import { Compartment } from '@codemirror/state';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- This module is the lazy chunk, loaded by LazyCodeField.
import { type EditorView, type KeyBinding, lineNumbers } from '@codemirror/view';
import { fileSyntax } from '@visor/editor/file-editor/file-syntax';
import { useFieldVim } from '@visor/editor/vim/useFieldVim';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useVimPreference } from '@visor/ui/vim/preference';
import { VimMode } from '@visor/ui/vim/VimMode';
import { type FC, useId, useLayoutEffect, useRef, useState } from 'react';

import { useTextEditor } from '@/web/shared/useTextEditor';

import { CodeFieldLabel, type CodeFieldProps } from './code-field-parts';
import './assets/code-field.css';

// Enter adds a line and Tab leaves the field, as in a textarea. Mod-Enter saves the form it's in.
const fieldKeys = (keys: readonly KeyBinding[]): readonly KeyBinding[] =>
  keys.filter(({ key }) => key !== 'Mod-Enter');

const attributesFor = ({ labelId, languageId, describedBy, isInvalid }: AttributeSource) => ({
  'aria-labelledby': labelId,
  'aria-describedby': [languageId, describedBy].filter(Boolean).join(' '),
  'aria-multiline': 'true',
  ...(isInvalid ? { 'aria-invalid': 'true' } : {}),
  role: 'textbox',
  spellcheck: 'false',
  autocorrect: 'off',
  autocapitalize: 'off',
});

type AttributeSource = {
  labelId: string;
  languageId: string;
  describedBy?: string;
  isInvalid?: boolean;
};

/**
 * A few lines of code in CodeMirror, colored as the code view colors its language, with a line
 * number for each line and the composer's Vim. It grows with its lines up to a cap, then scrolls.
 */
export const CodeField: FC<CodeFieldProps> = (props) => {
  const { label, value, language, isDisabled, isInvalid, placeholder, describedBy } = props;
  const { theme } = useSyntaxTheme();
  const vim = useFieldVim(useVimPreference(), {});
  const view = useRef<EditorView>(null);
  const labelId = useId();
  const languageId = useId();
  const [syntax] = useState(() => new Compartment());

  const host = useTextEditor({
    value,
    viewRef: view,
    isDisabled,
    placeholder,
    vim: vim.extension,
    maxLength: props.maxLength,
    attributes: attributesFor({ labelId, languageId, describedBy, isInvalid }),
    keyBindings: fieldKeys,
    extensions: [lineNumbers(), syntax.of([])],
    onChange: props.onChange,
    onKeyDown: () => false,
    onPaste: () => false,
    onDrop: () => false,
  });

  useLayoutEffect(() => {
    view.current?.dispatch({
      effects: syntax.reconfigure(fileSyntax({ language: language.id, theme })),
    });
  }, [syntax, language.id, theme]);

  return (
    <div
      className="code-field"
      {...{ [VIM.editor]: vim.mode, [VIM.pending]: vim.pending ? true : undefined }}
    >
      <CodeFieldLabel
        label={label}
        labelId={labelId}
        language={language.label}
        languageId={languageId}
      >
        <VimMode mode={vim.mode} />
      </CodeFieldLabel>
      <div ref={host} className="code-field-box" data-invalid={isInvalid || undefined} />
    </div>
  );
};
