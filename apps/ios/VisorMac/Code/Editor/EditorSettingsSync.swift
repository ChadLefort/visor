import SwiftUI
import VisorKit
import WebKit

// oxlint-disable-next-line visor/comments -- each open editor page applies a server settings change from its own stream
/// The in-app editor's settings, which the server keeps for every device: Settings saves a change there, and each open
/// editor, here or anywhere, takes it from the server as it arrives, without reloading.
struct EditorSettingsBinding {
  let app: AppModel
  let store: SettingsStore

  var current: InAppEditorSettings { InAppEditorSettings(saved: store.value(.editor)) }

  var settings: Binding<InAppEditorSettings> {
    Binding(
      get: { current },
      set: { next in
        guard next != current else { return }

        Task { await store.save(app.queries, now: [.editor: next.saved]) }
      })
  }
}

// oxlint-disable-next-line visor/comments -- the page keeps the languages it has opened in its own localStorage
enum EditorLanguagesSeen {
  /// The languages the editor pages in this app have opened, which each page keeps itself.
  static func read(from web: WKWebView) async -> [String] {
    let key = InAppEditorSettings.storageKey
    let js = """
      try {
        const raw = localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : null;
        return Array.isArray(parsed?.state?.languagesSeen) ? parsed.state.languagesSeen : [];
      } catch {
        return [];
      }
      """

    return (try? await web.callAsyncJavaScript(js, arguments: ["key": key], contentWorld: .page)) as? [String] ?? []
  }
}
