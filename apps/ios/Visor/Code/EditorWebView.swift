import SwiftUI
import VisorKit
import WebKit

/// The web app's code editor in a web view, signed in as the app is: a cookie of its own in a store
/// that doesn't outlive the screen, shown only once the page has drawn, so it never flashes white.
/// The page tells the app when there's a selection, and the app runs the page's own commands, like
/// Comment on these lines, from its bar and from the iPhone's edit menu.
struct EditorWebView: UIViewRepresentable {
  let url: URL
  let client: VisorClient
  let editor: EditorBridge

  final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let authority: Data?
    let editor: EditorBridge

    init(authority: Data?, editor: EditorBridge) {
      self.authority = authority
      self.editor = editor
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
      UIView.animate(withDuration: 0.2) { webView.alpha = 1 }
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

    // The paired Visor CA, trusted beside the system's anchors as the app's own requests trust it.
    func webView(
      _ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge
    ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
      guard
        challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
        let trust = challenge.protectionSpace.serverTrust,
        let authority, let certificate = SecCertificateCreateWithData(nil, authority as CFData)
      else { return (.performDefaultHandling, nil) }

      SecTrustSetAnchorCertificates(trust, [certificate] as CFArray)
      SecTrustSetAnchorCertificatesOnly(trust, false)

      return SecTrustEvaluateWithError(trust, nil)
        ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }

      switch type {
      case "ready": editor.ready = true
      case "selection": editor.selected = body["selected"] as? Bool ?? false
      default:
        #if DEBUG
          if type == "log" { editor.logs.append(body["text"] as? String ?? "") }
        #endif
      }
    }
  }

  // Tells the app whether text is selected: CodeMirror draws a selection as highlight layers, which
  // a read-only file has too, where the page's own text selection stays empty.
  private static let selectionScript = """
    let selected = false;
    const report = () => {
      const now = Boolean(document.querySelector('.cm-focused .cm-selectionBackground'))
        || Boolean(document.getSelection()?.toString().trim());

      if (now === selected) return;

      selected = now;
      window.webkit.messageHandlers.visorEditor.postMessage({ type: 'selection', selected });
    };

    new MutationObserver(report).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('selectionchange', report);
    """

  func makeCoordinator() -> Coordinator { Coordinator(authority: client.server.authority, editor: editor) }

  func makeUIView(context: Context) -> EditorWKWebView {
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = .nonPersistent()
    configuration.userContentController.add(context.coordinator, name: "visorEditor")
    configuration.userContentController.addUserScript(
      WKUserScript(source: Self.selectionScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true))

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
    web.alpha = 0
    web.navigationDelegate = context.coordinator
    #if DEBUG
      web.isInspectable = true
    #endif
    editor.web = web

    let request = URLRequest(url: url)

    if let session = client.cookie, let host = url.host(),
      let cookie = HTTPCookie(properties: [
        .name: session.name, .value: session.value, .domain: host, .path: "/",
        .secure: url.scheme == "https" ? "TRUE" : "FALSE",
      ])
    {
      configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { web.load(request) }
    } else {
      web.load(request)
    }

    return web
  }

  func updateUIView(_ web: EditorWKWebView, context: Context) {}

  static func dismantleUIView(_ web: EditorWKWebView, coordinator: Coordinator) {
    web.configuration.userContentController.removeScriptMessageHandler(forName: "visorEditor")
  }
}

/// The editor page as the app drives it: whether it's ready and has a selection, and running its
/// commands.
@Observable
final class EditorBridge {
  var ready = false
  var selected = false
  /// Why the page didn't load, which otherwise leaves the screen blank.
  var problem: String?
  #if DEBUG
    var logs: [String] = []
  #endif
  @ObservationIgnored weak var web: WKWebView?

  /// The page's commands the app offers, by their ids in `packages/editor/src/tab-commands.ts`.
  enum Command: String {
    case comment = "comment-lines"
    case explain = "explain-this"
    case fix = "fix-this"
    case definition = "go-to-definition"
    case findFiles = "find-files"
    case search = "search-code"
    case save = "save-file"

    var title: String {
      switch self {
      case .comment: "Comment"
      case .explain: "Explain"
      case .fix: "Fix"
      case .definition: "Definition"
      case .findFiles: "Find file"
      case .search: "Search"
      case .save: "Save"
      }
    }

    var symbol: String {
      switch self {
      case .comment: "text.bubble"
      case .explain: "questionmark.bubble"
      case .fix: "wrench.adjustable"
      case .definition: "arrow.up.forward.square"
      case .findFiles: "doc.text.magnifyingglass"
      case .search: "text.magnifyingglass"
      case .save: "square.and.arrow.down"
      }
    }
  }

  func run(_ command: Command) {
    web?.evaluateJavaScript("window.visorPhone?.run('\(command.rawValue)')")
  }
}

/// The editor's web view, whose edit menu adds the page's own actions on a selection.
final class EditorWKWebView: WKWebView {
  override func buildMenu(with builder: any UIMenuBuilder) {
    super.buildMenu(with: builder)

    guard builder.system == .context else { return }

    let actions = [EditorBridge.Command.comment, .explain, .fix].map { command in
      UIAction(title: command.title, image: UIImage(systemName: command.symbol)) { [weak self] _ in
        self?.evaluateJavaScript("window.visorPhone?.run('\(command.rawValue)')")
      }
    }

    builder.insertSibling(UIMenu(title: "Visor", options: .displayInline, children: actions), beforeMenu: .standardEdit)
  }
}
