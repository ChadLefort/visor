import type { LSPPlugin } from '@codemirror/lsp-client';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { ParameterInformation, SignatureHelp } from 'vscode-languageserver-protocol';

import { askAtCursor } from './at-cursor';
import { docsBox } from './docs-box';
import { tooltipSlot } from './tooltip-slot';

const activeRange = (
  label: string,
  parameter: ParameterInformation | undefined,
): [number, number] | undefined => {
  if (!parameter) {
    return undefined;
  }

  if (typeof parameter.label !== 'string') {
    return parameter.label;
  }

  const at = label.indexOf(parameter.label);

  return at < 0 ? undefined : [at, at + parameter.label.length];
};

const signatureDom = (plugin: LSPPlugin, help: SignatureHelp) => {
  const signature = help.signatures[help.activeSignature ?? 0];

  if (!signature) {
    return undefined;
  }

  const dom = document.createElement('div');
  const code = document.createElement('div');
  const index = signature.activeParameter ?? help.activeParameter ?? 0;
  const range = activeRange(signature.label, signature.parameters?.[index]);

  dom.append(code);
  code.className = 'cm-lsp-signature';

  if (range) {
    const active = document.createElement('span');

    active.className = 'cm-lsp-active-parameter';
    active.textContent = signature.label.slice(...range);
    code.append(signature.label.slice(0, range[0]), active, signature.label.slice(range[1]));
  } else {
    code.textContent = signature.label;
  }

  if (signature.documentation) {
    const docs = docsBox();

    docs.innerHTML = plugin.docToHTML(signature.documentation, 'markdown');
    dom.append(docs);
  }

  return dom;
};

const signatureTip = tooltipSlot((tip, transaction) =>
  transaction.docChanged ? { ...tip, pos: transaction.changes.mapPos(tip.pos) } : tip,
);

export const closeSignature = signatureTip.close;

export const askSignature = async (view: EditorView) => {
  const found = await askAtCursor<SignatureHelp | null>(view, 'textDocument/signatureHelp', {
    context: { triggerKind: 1, isRetrigger: false },
  });

  if (!found) {
    return true;
  }

  if (typeof found === 'string') {
    return found;
  }

  const { plugin, pos, value: help } = found;
  const dom = help && signatureDom(plugin, help);

  view.dispatch({
    effects: signatureTip.set.of(
      dom ? { pos, above: true, create: () => ({ dom, offset: { x: 0, y: 4 } }) } : null,
    ),
  });

  return Boolean(dom);
};

const OPENS = /[(,<]/;

const watchTyping = ViewPlugin.define((view) => ({
  update: (update) => {
    const open = update.state.field(signatureTip.field, false);

    const { head } = update.state.selection.main;

    const typed =
      update.docChanged &&
      update.transactions.some((transaction) => transaction.isUserEvent('input.type')) &&
      OPENS.test(update.state.sliceDoc(head - 1, head));

    if (typed || (open && (update.docChanged || update.selectionSet))) {
      queueMicrotask(() => void askSignature(view));
    }
  },
}));

const signatureTheme = EditorView.theme({
  '.cm-tooltip .cm-lsp-signature': {
    maxWidth: 'min(640px, 80cqw)',
    padding: 'var(--space-1) var(--space-3)',
    color: 'var(--muted)',
    fontFamily: 'var(--mono)',
    fontSize: 'var(--text-sm)',
  },
  '.cm-tooltip .cm-lsp-signature + .cm-lsp-documentation': {
    paddingTop: '0',
  },
  '.cm-tooltip .cm-lsp-active-parameter': { color: 'var(--accent)', fontWeight: '600' },
});

export const lspSignature = [signatureTip.field, watchTyping, signatureTheme];
