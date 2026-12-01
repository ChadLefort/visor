import SwiftUI
import VisorKit
import WebKit

extension WKSecurityOrigin {
  /// Whether this is `origin`. WebKit gives a scheme's default port as 0.
  func matches(_ origin: URL) -> Bool {
    let scheme = origin.scheme?.lowercased() ?? ""
    let port = { (port: Int?) in port ?? (scheme == "https" ? 443 : 80) }

    return `protocol`.lowercased() == scheme && host.lowercased() == origin.host()?.lowercased()
      && port(self.port == 0 ? nil : self.port) == port(origin.port)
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

struct EditorWebView: UIViewRepresentable {
  let url: URL
  let client: VisorClient
  let editor: EditorBridge

  final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let server: Server
    let editor: EditorBridge

    init(server: Server, editor: EditorBridge) {
      self.server = server
      self.editor = editor
    }

    // The page holds the owner's session and talks to the app, so it stays on Visor's own pages.
    // A link elsewhere opens outside the app.
    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
      guard action.targetFrame?.isMainFrame ?? true, let url = action.request.url, !url.sameOrigin(as: server.origin)
      else { return .allow }

      if action.navigationType == .linkActivated, ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
        await UIApplication.shared.open(url)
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

    func webView(
      _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
    ) {
      failed(error)
    }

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
  }

  @MainActor private static let storage = WKWebsiteDataStore(
    forIdentifier: UUID(
      uuid: (0x56, 0x49, 0x53, 0x4F, 0x52, 0x2D, 0x48, 0x4F, 0x53, 0x54, 0x45, 0x44, 0x50, 0x41, 0x47, 0x45)))

  @MainActor static func forgetStorage() async {
    await storage.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
  }

  func makeCoordinator() -> Coordinator { Coordinator(server: client.server, editor: editor) }

  func makeUIView(context: Context) -> EditorWKWebView {
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = Self.storage
    configuration.userContentController.add(context.coordinator, name: "visorEditor")

    #if DEBUG
      // The page's errors, for tours to read where there's no inspector.
      configuration.userContentController.addUserScript(
        WKUserScript(
          source: """
            const post = (text) => window.webkit.messageHandlers.visorEditor.postMessage({ type: 'log', text: String(text) });
            window.addEventListener('error', (event) => post(event.message));
            window.addEventListener('unhandledrejection', (event) => post(event.reason));
            const error = console.error;
            console.error = (...args) => { post(args.join(' ')); error(...args); };
            setTimeout(() => post('host ' + document.documentElement.hasAttribute('data-phone-host') + ' run ' + typeof window.visorPhone + ' hydrated ' + document.documentElement.hasAttribute('data-hydrated')), 8000);
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    #endif

    let web = EditorWKWebView(frame: .zero, configuration: configuration)

    web.isOpaque = false
    web.backgroundColor = .clear
    web.scrollView.backgroundColor = .clear
    web.navigationDelegate = context.coordinator
    #if DEBUG
      web.isInspectable = true
    #endif
    editor.load(url, in: web, client: client)

    return web
  }

  func updateUIView(_ web: EditorWKWebView, context: Context) {}

  static func dismantleUIView(_ web: EditorWKWebView, coordinator: Coordinator) {
    web.configuration.userContentController.removeScriptMessageHandler(forName: "visorEditor")
  }
}
