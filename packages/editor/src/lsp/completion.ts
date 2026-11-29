import { insertCompletionText, pickedCompletion, snippet } from '@codemirror/autocomplete';
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { LSPPlugin } from '@codemirror/lsp-client';

import { completionMenu } from '../file-editor/completion-menu';
import { renderDocs } from './docs';
import { requestResult } from './session-client';

type Place = { line: number; character: number };

type Range = { start: Place; end: Place };

type Docs = string | { kind: 'markdown' | 'plaintext'; value: string };

export type CompletionItem = {
  label: string;
  kind?: number;
  detail?: string;
  labelDetails?: { description?: string };
  documentation?: Docs;
  filterText?: string;
  sortText?: string;
  insertText?: string;
  insertTextFormat?: 1 | 2;
  textEditText?: string;
  textEdit?: { newText: string; range?: Range; insert?: Range };
  additionalTextEdits?: { range: Range; newText: string }[];
  data?: { autoImport?: unknown };
};

const KINDS: Record<number, string> = {
  1: 'text',
  2: 'method',
  3: 'function',
  4: 'class',
  5: 'property',
  6: 'variable',
  7: 'class',
  8: 'interface',
  9: 'namespace',
  10: 'property',
  12: 'constant',
  13: 'enum',
  14: 'keyword',
  20: 'enum',
  21: 'constant',
  22: 'class',
  25: 'type',
};

const resolve = async (plugin: LSPPlugin, item: CompletionItem) =>
  plugin.client.serverCapabilities?.completionProvider?.resolveProvider
    ? requestResult<CompletionItem, CompletionItem>(plugin.client, 'completionItem/resolve', item)
    : { ok: true as const, value: item };

export const describeItem = ({ detail, documentation, data }: CompletionItem) => {
  const docs = typeof documentation === 'string' ? documentation : documentation?.value;
  // An auto-import's detail is a sentence, not a signature.
  const heading = detail && !data?.autoImport ? `\`\`\`\n${detail}\n\`\`\`` : detail;

  return [heading, docs].filter(Boolean).join('\n\n');
};

// The import arrives after the name, so what's been typed since has to be mapped across.
const addImports = (plugin: LSPPlugin, item: CompletionItem) => {
  plugin.client.sync();

  void plugin.client
    .withMapping(async (mapping) => {
      const result = await resolve(plugin, item);

      if (!result.ok) return;

      const { additionalTextEdits } = result.value;
      const { view } = plugin;

      if (!additionalTextEdits?.length || !view.dom.isConnected) return;

      view.dispatch({
        changes: additionalTextEdits.map(({ range, newText }) => ({
          from: mapping.mapPosition(plugin.uri, range.start),
          to: mapping.mapPosition(plugin.uri, range.end),
          insert: newText,
        })),
      });
    })
    // The name is already in; only its import is missing, which the server's own diagnostics show.
    .catch(() => {});
};

const toOption = (plugin: LSPPlugin, item: CompletionItem): Completion => {
  const text = item.textEdit?.newText ?? item.insertText ?? item.label;
  let details: ReturnType<typeof resolve> | undefined;

  return {
    label: item.filterText ?? item.label,
    displayLabel: item.label,
    type: item.kind ? KINDS[item.kind] : undefined,
    detail: item.labelDetails?.description ?? item.detail,
    sortText: item.sortText,
    info: async () => {
      details ??= resolve(plugin, item);

      const result = await details;
      const markdown = result.ok ? describeItem(result.value) : result.error.message;

      if (!markdown) return null;

      const html = plugin.docToHTML({ kind: 'markdown', value: markdown }, 'markdown');

      return { dom: await renderDocs(plugin.view, html) };
    },
    apply: (view, completion, from, to) => {
      if (item.insertTextFormat === 2) {
        // CodeMirror links fields but needs the default repeated at each occurrence.
        const tokens = /\\([$}\\])|\$(?:(\d+)|\{(\d+)(?::((?:\\.|[^}\\])*))?\})|[{}]/g;
        const defaults = new Map<string, string>();

        for (const match of text.matchAll(tokens)) {
          if (match[3] && match[4] !== undefined && !defaults.has(match[3])) {
            defaults.set(match[3], match[4]);
          }
        }

        const template = text.replace(
          tokens,
          (
            match,
            escaped: string | undefined,
            short: string | undefined,
            braced: string | undefined,
            _default: string | undefined,
            offset: number,
          ) => {
            if (escaped) return escaped === '$' && text[offset + 2] === '{' ? '$\\' : escaped;

            const field = short ?? braced;

            return field === undefined
              ? match === '{' && text[offset - 1] === '#'
                ? String.raw`\{`
                : match
              : `\${${field}:${(defaults.get(field) ?? '').replaceAll(/\\([$}\\])/g, '$1')}}`;
          },
        );

        snippet(template)(view, completion, from, to);
      } else {
        view.dispatch({
          ...insertCompletionText(view.state, text, from, to),
          annotations: pickedCompletion.of(completion),
        });
      }

      if (item.data?.autoImport || item.additionalTextEdits?.length) addImports(plugin, item);
    },
  };
};

const triggerFor = (plugin: LSPPlugin, context: CompletionContext) => {
  if (context.explicit) return { triggerKind: 1 };

  const typed = context.state.sliceDoc(context.pos - 1, context.pos);
  const capabilities = plugin.client.serverCapabilities?.completionProvider;

  if (capabilities?.triggerCharacters?.includes(typed)) {
    return { triggerKind: 2, triggerCharacter: typed };
  }

  return /[a-zA-Z_$]/.test(typed) ? { triggerKind: 1 } : undefined;
};

const replacedRange = (context: CompletionContext, items: readonly CompletionItem[]) => {
  const edit = items[0]?.textEdit;
  const range = edit?.range ?? edit?.insert;

  if (range) {
    const line = context.state.doc.lineAt(context.pos);

    return { from: line.from + range.start.character, to: line.from + range.end.character };
  }

  return { from: context.matchBefore(/[\w$]+$/)?.from ?? context.pos, to: context.pos };
};

const completionSource = async (context: CompletionContext): Promise<CompletionResult | null> => {
  const plugin = context.view && LSPPlugin.get(context.view);
  const trigger = plugin && triggerFor(plugin, context);

  if (!plugin || !trigger) return null;

  plugin.client.sync();

  const params = {
    textDocument: { uri: plugin.uri },
    position: plugin.toPosition(context.pos),
    context: trigger,
  };

  context.addEventListener('abort', () => plugin.client.cancelRequest(params));

  const result = await requestResult<
    unknown,
    | {
        items: CompletionItem[];
        isIncomplete?: boolean;
        itemDefaults?: {
          insertTextFormat?: 1 | 2;
          editRange?: Range | { insert: Range; replace: Range };
        };
      }
    | CompletionItem[]
    | null
  >(plugin.client, 'textDocument/completion', params);

  if (!result.ok || !result.value) return null;

  const found = result.value;
  const list = Array.isArray(found) ? { items: found } : found;
  const defaults = list.itemDefaults;
  const editRange = defaults?.editRange;
  const range = editRange && ('insert' in editRange ? editRange.insert : editRange);

  const items = list.items.map((item) => ({
    ...item,
    insertTextFormat: item.insertTextFormat ?? defaults?.insertTextFormat,
    textEdit:
      item.textEdit ??
      (range ? { range, newText: item.textEditText ?? item.insertText ?? item.label } : undefined),
  }));

  return {
    ...replacedRange(context, items),
    options: items.map((item) => toOption(plugin, item)),
    validFor: list.isIncomplete ? undefined : /^[\w$]*$/,
  };
};

export const lspCompletion = completionMenu({ override: [completionSource] });
