import { EditorView } from '@codemirror/view';

/** The box a hover, the signature, an error or a git popup shows its text in. */
export const docsBox = () => {
  const dom = document.createElement('div');

  dom.className = 'cm-lsp-documentation';

  return dom;
};

export const docsTheme = EditorView.theme({
  '.cm-tooltip .cm-lsp-documentation': {
    boxSizing: 'border-box',
    maxWidth: 'min(720px, 80cqw)',
    maxHeight: 'min(560px, 70vh)',
    overflow: 'auto',
    padding: 'var(--space-2) var(--space-3)',
    fontFamily: 'var(--sans)',
    fontSize: 'var(--text-sm)',
    lineHeight: '1.5',
  },
  '.cm-lsp-documentation > :first-child': { marginTop: '0' },
  '.cm-lsp-documentation > :last-child': { marginBottom: '0' },
  '.cm-lsp-documentation p': { margin: 'var(--space-1) 0' },
  '.cm-lsp-documentation pre': {
    margin: '0',
    color: 'var(--file-editor-fg, var(--text))',
    fontFamily: 'var(--mono)',
    lineHeight: '1.45',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  // The signature on top, with what it says about itself below.
  '.cm-lsp-documentation pre + *': {
    marginTop: 'var(--space-2)',
    paddingTop: 'var(--space-2)',
    borderTop: '1px solid var(--border-subtle)',
  },
  '.cm-lsp-documentation code': { fontFamily: 'var(--mono)', fontSize: '0.95em' },
  '.cm-lsp-documentation a': { color: 'var(--accent)' },
});
