import { type LSPClient, LSPPlugin, Workspace, type WorkspaceFile } from '@codemirror/lsp-client';
import type { ChangeSet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

type SharedFile = WorkspaceFile & { views: EditorView[] };

/** What keeps one view's edits until the server hears of them, as the client's own plugin does. */
type SyncedView = { view: EditorView; unsyncedChanges: ChangeSet; clear: () => void };

type SyncedOf = (view: EditorView) => SyncedView | null;

/**
 * The client's own workspace refuses a second editor on a file, which a split can have. The server
 * only ever sees one document: the panes hold the same text, so the first speaks for both.
 */
class SharedFileWorkspace extends Workspace {
  files: SharedFile[] = [];

  private readonly versions = new Map<string, number>();

  constructor(
    client: LSPClient,
    private readonly syncedOf: SyncedOf,
  ) {
    super(client);
  }

  private pluginsOf({ views }: SharedFile) {
    return views.flatMap((view) => this.syncedOf(view) ?? []);
  }

  private nextVersion(uri: string) {
    const version = (this.versions.get(uri) ?? -1) + 1;

    this.versions.set(uri, version);

    return version;
  }

  syncFiles() {
    return this.files.flatMap((file) => {
      const plugins = this.pluginsOf(file);
      const [plugin] = plugins;

      if (!plugin || plugin.unsyncedChanges.empty) return [];

      const update = { changes: plugin.unsyncedChanges, file, prevDoc: file.doc };

      file.doc = plugin.view.state.doc;
      file.version = this.nextVersion(file.uri);

      for (const each of plugins) each.clear();

      return [update];
    });
  }

  openFile(uri: string, languageId: string, view: EditorView) {
    const open = this.files.find((file) => file.uri === uri);

    if (open) {
      open.views.push(view);

      return;
    }

    const file: SharedFile = {
      uri,
      languageId,
      version: this.nextVersion(uri),
      doc: view.state.doc,
      views: [view],
      getView: () => file.views[0] ?? null,
    };

    this.files.push(file);
    this.client.didOpen(file);
  }

  closeFile(uri: string, view: EditorView) {
    const file = this.files.find((open) => open.uri === uri);

    if (!file) return;

    file.views = file.views.filter((open) => open !== view);

    if (file.views.length) return;

    this.files = this.files.filter((open) => open !== file);
    this.client.didClose(uri);
  }
}

export const sharedFileWorkspace = (client: LSPClient) =>
  new SharedFileWorkspace(client, (view) => LSPPlugin.get(view));

/** The same, for a client whose files follow a plugin of their own, like Copilot's. */
export const fileWorkspaceOf = (syncedOf: SyncedOf) => (client: LSPClient) =>
  new SharedFileWorkspace(client, syncedOf);
