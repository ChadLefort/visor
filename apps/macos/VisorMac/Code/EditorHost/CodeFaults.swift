#if DEBUG
  import Foundation
  import notify
  import WebKit

  // oxlint-disable-next-line visor/comments -- notifyutil name used by the Code editor dump
  /// `notifyutil -p com.visor.mac.code-dump` logs the live state of every open Code editor session.
  enum CodeFaults {
    private static var listening = false

    static func watch(_ web: WKWebView) {
      _ = web

      guard !listening else { return }

      listening = true

      var token: Int32 = 0

      notify_register_dispatch("com.visor.mac.code-dump", &token, .main) { _ in
        MainActor.assumeIsolated { CodeSession.dumpAll() }
      }
    }
  }
#endif
