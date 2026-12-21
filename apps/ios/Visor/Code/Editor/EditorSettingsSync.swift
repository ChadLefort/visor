import SwiftUI
import VisorKit
import WebKit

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
