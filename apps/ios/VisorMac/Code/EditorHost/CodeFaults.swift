#if DEBUG
  import Foundation
  import notify
  import WebKit

  // oxlint-disable-next-line visor/comments -- notifyutil names used by the Code editor's recovery runs
  /// `notifyutil -p com.visor.mac.code-reload` makes every editor page reload itself, and
  /// `notifyutil -p com.visor.mac.code-blank` empties it and drops its methods, so runs can prove the host recovers.
  enum CodeFaults {
    private static let pages = NSHashTable<WKWebView>.weakObjects()
    private static var listening = false

    static func watch(_ web: WKWebView) {
      pages.add(web)

      guard !listening else { return }

      listening = true
      listen("com.visor.mac.code-reload", script: "location.reload()")
      listen("com.visor.mac.code-blank", script: "window.visorPhone = undefined; document.body.replaceChildren()")
      listenAction("com.visor.mac.code-dump") { CodeSession.dumpAll() }
    }

    private static func listen(_ name: String, script: String) {
      listenAction(name) {
        for web in pages.allObjects { web.evaluateJavaScript(script) }
      }
    }

    private static func listenAction(_ name: String, perform: @escaping @MainActor () -> Void) {
      var token: Int32 = 0

      notify_register_dispatch(name, &token, .main) { _ in
        MainActor.assumeIsolated { perform() }
      }
    }
  }
#endif
