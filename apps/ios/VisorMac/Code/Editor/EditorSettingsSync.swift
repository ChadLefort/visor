import Foundation
import Observation
import VisorKit
import WebKit

@MainActor
@Observable
final class InAppEditorStore {
  static let shared = InAppEditorStore()

  private static let defaultsKey = "inAppEditorSettings"

  var settings: InAppEditorSettings {
    didSet {
      guard settings != oldValue else { return }

      save()
      CodeSession.applyEditorSettings()
    }
  }

  private init() {
    if let data = UserDefaults.standard.data(forKey: Self.defaultsKey),
      let decoded = try? JSONDecoder().decode(InAppEditorSettings.self, from: data)
    {
      settings = decoded
    } else {
      settings = InAppEditorSettings.defaults
    }
  }

  private func save() {
    guard let data = try? JSONEncoder().encode(settings) else { return }

    UserDefaults.standard.set(data, forKey: Self.defaultsKey)
  }
}

@MainActor
enum EditorSettingsSync {
  static func install(in configuration: WKWebViewConfiguration) {
    configuration.userContentController.addUserScript(
      WKUserScript(
        source: script(for: InAppEditorStore.shared.settings),
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true))
  }

  private static let applied = NSMapTable<WKWebView, NSString>.weakToStrongObjects()

  static func apply(to web: WKWebView, force: Bool = false) {
    let source = script(for: InAppEditorStore.shared.settings) as NSString

    guard force || applied.object(forKey: web) != source else { return }

    applied.setObject(source, forKey: web)
    web.evaluateJavaScript(source as String)
  }

  static func readLanguagesSeen(from web: WKWebView) async -> [String] {
    let key = InAppEditorSettings.storageKey
    let js = """
      try {
        const raw = localStorage.getItem(\(quoted(key)));
        const parsed = raw ? JSON.parse(raw) : null;
        return Array.isArray(parsed?.state?.languagesSeen) ? parsed.state.languagesSeen : [];
      } catch {
        return [];
      }
      """

    return (try? await web.callAsyncJavaScript(js, arguments: [:], contentWorld: .page)) as? [String] ?? []
  }

  private static func script(for settings: InAppEditorSettings) -> String {
    let key = quoted(InAppEditorSettings.storageKey)
    let patch = settings.patchJSON()

    return """
      (() => {
        try {
          const key = \(key);
          const patch = \(patch);
          const raw = localStorage.getItem(key);
          const current = raw ? JSON.parse(raw) : null;
          const base = current && typeof current === 'object' && current.state && typeof current.state === 'object'
            ? current.state : {};
          const state = Object.assign({}, base, patch);
          localStorage.setItem(key, JSON.stringify({ state, version: 1 }));
          window.dispatchEvent(new StorageEvent('storage', { key }));
        } catch {}
      })();
      """
  }

  private static func quoted(_ value: String) -> String {
    guard let data = try? JSONEncoder().encode(value), let text = String(data: data, encoding: .utf8) else {
      return "\"\""
    }

    return text
  }
}
