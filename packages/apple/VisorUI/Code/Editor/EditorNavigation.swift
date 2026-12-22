import SwiftUI
import VisorKit
import WebKit

extension WKSecurityOrigin {
  // oxlint-disable-next-line visor/comments -- WebKit reports a default port as 0
  /// WebKit gives a scheme's default port as 0.
  func matches(_ origin: URL) -> Bool {
    let scheme = origin.scheme?.lowercased() ?? ""
    let port = { (port: Int?) in port ?? (scheme == "https" ? 443 : 80) }

    return `protocol`.lowercased() == scheme && host.lowercased() == origin.host()?.lowercased()
      && port(self.port == 0 ? nil : self.port) == port(origin.port)
  }
}

extension VisorClient {
  func codePage(_ query: [URLQueryItem]) -> URL? {
    var parts = URLComponents(url: server.origin, resolvingAgainstBaseURL: false)

    parts?.path = "/code"
    parts?.queryItems = query

    return parts?.url
  }
}

struct EditorPage: View {
  let url: URL
  let client: VisorClient
  let editor: EditorBridge

  var body: some View {
    EditorWebView(url: url, client: client, editor: editor)
      .opacity(editor.ready ? 1 : 0)
      .overlay {
        if !editor.ready && editor.problem == nil { MascotLoading(size: 120).ignoresSafeArea() }
      }
      .animation(.easeInOut(duration: 0.2), value: editor.ready)
  }
}

extension EditorWebView {
  final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    static let handler = "visorEditor"

    let server: Server
    let editor: EditorBridge

    init(server: Server, editor: EditorBridge) {
      self.server = server
      self.editor = editor
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
      guard action.targetFrame?.isMainFrame ?? true, let url = action.request.url, !url.sameOrigin(as: server.origin)
      else { return .allow }

      if action.navigationType == .linkActivated, ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
        await SystemLinks.open(url)
      }

      return .cancel
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse
    ) async -> WKNavigationResponsePolicy {
      if response.isForMainFrame, let status = (response.response as? HTTPURLResponse)?.statusCode,
        !(200..<300).contains(status)
      {
        editor.problem = "The editor page answered \(status) \(HTTPURLResponse.localizedString(forStatusCode: status))."
      }

      return .allow
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
      failed(error)
    }

    // oxlint-disable-next-line visor/comments -- WebKit leaves a blank page when the web content process dies
    /// WebKit leaves the page blank when its process dies, so it loads again and the editor waits for it.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
      CodeLog.reload("webContentProcessDidTerminate")
      editor.ready = false
      webView.reload()
    }

    func webView(
      _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
    ) {
      failed(error)
    }

    // oxlint-disable-next-line visor/comments -- WebKit fails a replaced load with URLError.cancelled
    // A load the page itself replaced, like a redirect, isn't a failure.
    private func failed(_ error: any Error) {
      guard (error as? URLError)?.code != .cancelled else { return }

      editor.problem = error.localizedDescription
    }

    func webView(
      _ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge
    ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
      ServerTrust.answer(challenge, authority: server.authority, for: Set(server.origin.host().map { [$0] } ?? []))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      guard message.frameInfo.securityOrigin.matches(server.origin),
        let message = try? EditorMessage(body: message.body)
      else { return }

      editor.receive(message)
    }

    func configuration() -> WKWebViewConfiguration {
      let configuration = WKWebViewConfiguration()

      configuration.websiteDataStore = EditorWebView.storage
      configuration.userContentController.add(self, name: Self.handler)

      configuration.userContentController.addUserScript(
        WKUserScript(
          source: """
            (() => {
              const safe = (v) => typeof v === 'string' ? v : (v instanceof Error ? v.message : (v == null ? String(v) : typeof v));
              const post = (tag, parts) => {
                try {
                  const text = (tag + ' ' + parts.map(safe).join(' ')).replace(/\\s+/g, ' ').slice(0, 200);
                  window.webkit.messageHandlers.visorEditor.postMessage({ type: 'log', text });
                } catch {}
              };
              window.addEventListener('error', (e) => post('js-error', [e.message || 'error', e.filename ? e.filename.split('/').pop() + ':' + e.lineno : '']));
              window.addEventListener('unhandledrejection', (e) => post('js-reject', [e.reason]));
              const origErr = console.error;
              console.error = (...args) => { post('console.error', args); origErr.apply(console, args); };
              const origWarn = console.warn;
              console.warn = (...args) => { post('console.warn', args); origWarn.apply(console, args); };
            })();
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))

      #if DEBUG
        configuration.userContentController.addUserScript(
          WKUserScript(
            source: """
              setTimeout(() => {
                try {
                  window.webkit.messageHandlers.visorEditor.postMessage({
                    type: 'log',
                    text: 'host ' + document.documentElement.hasAttribute('data-phone-host') + ' run ' + typeof window.visorPhone + ' hydrated ' + document.documentElement.hasAttribute('data-hydrated')
                  });
                } catch {}
              }, 8000);
              """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
      #endif

      return configuration
    }

    func release(_ web: WKWebView) {
      web.configuration.userContentController.removeScriptMessageHandler(forName: Self.handler)
    }
  }

  static let storage = WKWebsiteDataStore(
    forIdentifier: UUID(
      uuid: (0x56, 0x49, 0x53, 0x4F, 0x52, 0x2D, 0x48, 0x4F, 0x53, 0x54, 0x45, 0x44, 0x50, 0x41, 0x47, 0x45)))

  static func forgetStorage() async {
    await storage.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
  }
}
