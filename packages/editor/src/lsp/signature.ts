import { LSPPlugin } from '@codemirror/lsp-client';
import { StateEffect, StateField } from '@codemirror/state';
import { EditorView, showTooltip, ViewPlugin } from '@codemirror/view';
import type { Tooltip } from '@codemirror/view';

import { docsBox } from './docs-box';
import { requestResult } from './session-client';

type Parameter = { label: string | [number, number] };

type SignatureHelp = {
  signatures: {
    label: string;
    documentation?: Parameters<LSPPlugin['docToHTML']>[0];
    parameters?: Parameter[];
    activeParameter?: number;
  }[];
  activeSignature?: number;
  activeParameter?: number;
} | null;

export const activeRange = (
  label: string,
  parameter: Parameter | undefined,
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

const signatureDom = (plugin: LSPPlugin, help: NonNullable<SignatureHelp>) => {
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

const setSignature = StateEffect.define<Tooltip | null>();

const signatureTip = StateField.define<Tooltip | null>({
  create: () => null,
  update: (tip, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setSignature));

    if (set?.is(setSignature)) {
      return set.value;
    }

    return tip && transaction.docChanged
      ? { ...tip, pos: transaction.changes.mapPos(tip.pos) }
      : tip;
  },
  provide: (field) => showTooltip.from(field),
});

export const closeSignature = (view: EditorView) => {
  if (view.state.field(signatureTip, false)) {
    view.dispatch({ effects: setSignature.of(null) });
  }

  return false;
};

export const askSignature = async (view: EditorView) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) {
    return false;
  }

  const { doc } = view.state;
  const pos = view.state.selection.main.head;

  plugin.client.sync();

  const result = await requestResult<unknown, SignatureHelp>(
    plugin.client,
    'textDocument/signatureHelp',
    {
      textDocument: { uri: plugin.uri },
      position: plugin.toPosition(pos),
      context: { triggerKind: 1, isRetrigger: false },
    },
  );

  if (!result.ok) {
    return result.error.message;
  }

  const help = result.value;

  if (!view.dom.isConnected || view.state.doc !== doc || view.state.selection.main.head !== pos) {
    return true;
  }

  const dom = help && signatureDom(plugin, help);

  view.dispatch({
    effects: setSignature.of(
      dom ? { pos, above: true, create: () => ({ dom, offset: { x: 0, y: 4 } }) } : null,
    ),
  });

  return Boolean(dom);
};

const OPENS = /[(,<]$/;

const watchTyping = ViewPlugin.define((view) => ({
  update: (update) => {
    const open = update.state.field(signatureTip, false);

    const typed =
      update.docChanged &&
      update.transactions.some((transaction) => transaction.isUserEvent('input.type')) &&
      OPENS.test(update.state.sliceDoc(0, update.state.selection.main.head));

    // After this update, since asking syncs the document.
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

export const lspSignature = [signatureTip, watchTyping, signatureTheme];
