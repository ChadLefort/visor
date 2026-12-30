import { LSPPlugin } from '@codemirror/lsp-client';
import type { EditorView } from '@codemirror/view';

import { NO_SERVER } from './language';
import { stillAt } from './position';
import { requestResult } from './session-client';

export const askAtCursor = async <Result>(view: EditorView, method: string, extra?: object) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const { doc } = view.state;
  const pos = view.state.selection.main.head;

  plugin.client.sync();

  const result = await requestResult<Result>(plugin.client, method, {
    textDocument: { uri: plugin.uri },
    position: plugin.toPosition(pos),
    ...extra,
  });

  if (!result.ok) return result.error.message;

  return stillAt(view, doc, pos) ? { plugin, pos, value: result.value } : undefined;
};
