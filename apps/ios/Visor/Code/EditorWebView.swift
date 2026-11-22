import SwiftUI
import VisorKit
import WebKit

/// The web app's code editor in a web view, signed in as the app is: a cookie of its own in a store
/// that doesn't outlive the screen, shown only once the page has drawn, so it never flashes white.
/// The page tells the app when there's a selection, and the app runs the page's own commands, like
/// Comment on these lines, from its bar and from the iPhone's edit menu. Comments are the app's own
/// sheets: the page marks the lines threads are on and reports them (`code/phone-comments.ts`).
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

    static func decode<T: Decodable>(_ type: T.Type, _ body: Any) -> T? {
      guard JSONSerialization.isValidJSONObject(body), let data = try? JSONSerialization.data(withJSONObject: body)
      else { return nil }

      return try? JSONDecoder().decode(type, from: data)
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
      case "ready": editor.pageReady()
      case "selection": editor.selected = body["selected"] as? Bool ?? false
      case "comments": editor.received(body)
      case "compose": editor.composing = Self.decode(CodeCommentRequest.self, body)
      case "open": editor.open(body["ids"] as? [String] ?? [])
      case "tabs": editor.receivedTabs(body)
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

  /// One store for every editor screen while the app runs, so a folder's open files carry from one
  /// file opened in the tree to the next, as the web keeps them.
  @MainActor private static let storage = WKWebsiteDataStore.nonPersistent()

  func makeCoordinator() -> Coordinator { Coordinator(authority: client.server.authority, editor: editor) }

  func makeUIView(context: Context) -> EditorWKWebView {
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = Self.storage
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
    editor.kept = SentComments(origin: client.server.origin.absoluteString)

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

/// The editor page as the app drives it: whether it's ready and has a selection, running its
/// commands, and the comments on the open file.
@Observable
final class EditorBridge {
  let folder: String
  var ready = false
  var selected = false
  /// Why the page didn't load, which otherwise leaves the screen blank.
  var problem: String?
  /// The open file's comment threads, down the file.
  var threads: [CodeThread] = []
  /// Lines the page asked for a comment on.
  var composing: CodeCommentRequest?
  /// The thread a tapped marker opened.
  var reading: String?
  /// More than one thread starts on a tapped line, or the owner asked for them all.
  var listing = false
  /// The open files, in place of the page's tab row, and the one showing.
  var tabs: [EditorTabsReport.Tab] = []
  var active: String?
  #if DEBUG
    var logs: [String] = []
  #endif
  @ObservationIgnored weak var web: WKWebView?
  @ObservationIgnored var kept: SentComments?
  // The page's sent comments are saved only once what was saved before is back in it, or an empty
  // page would write over them.
  @ObservationIgnored private var seeded = false

  init(folder: String) {
    self.folder = folder
  }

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

  func pageReady() {
    ready = true

    Task {
      if let saved = kept?.load(folder), let sent = try? JSONSerialization.jsonObject(with: saved) {
        _ = try? await call("seed", ["folder": folder, "sent": sent])
      }

      seeded = true
    }
  }

  func received(_ body: [String: Any]) {
    guard let report = EditorWebView.Coordinator.decode(CodeCommentReport.self, body), report.folder == folder
    else { return }

    threads = report.threads.ordered()

    if seeded, let sent = body["kept"], let data = try? JSONSerialization.data(withJSONObject: sent) {
      kept?.save(data, for: folder)
    }
  }

  func receivedTabs(_ body: [String: Any]) {
    guard let report = EditorWebView.Coordinator.decode(EditorTabsReport.self, body), report.folder == folder
    else { return }

    tabs = report.tabs
    active = report.active
  }

  /// Shows an open file, closes one (the page asks first about unsaved changes), or closes the rest.
  func openTab(_ path: String) { tabCall("openTab", path) }

  func closeTab(_ path: String) { tabCall("closeTab", path) }

  func closeOtherTabs(_ path: String) { tabCall("closeOtherTabs", path) }

  private func tabCall(_ method: String, _ path: String) {
    Task { _ = try? await call(method, ["path": path]) }
  }

  func open(_ ids: [String]) {
    if ids.count == 1 { reading = ids.first } else if !ids.isEmpty { listing = true }
  }

  /// Asks the page (`visorPhone` in `commands/phone-host.ts`), with arguments rather than script
  /// text, so nothing written can run.
  @discardableResult
  func call(_ method: String, _ input: [String: Any] = [:]) async throws -> Any? {
    guard let web else { throw VisorError(status: 0, message: "The editor isn't open.") }

    return try await web.callAsyncJavaScript(
      "return await window.visorPhone[method](input)", arguments: ["method": method, "input": input],
      contentWorld: .page)
  }
}

/// The owner's sent comments in each folder of a Visor, which the editor's page would lose with its
/// screen, since its storage doesn't outlive it.
struct SentComments {
  let origin: String

  func load(_ folder: String) -> Data? { UserDefaults.standard.data(forKey: key(folder)) }

  func save(_ data: Data, for folder: String) { UserDefaults.standard.set(data, forKey: key(folder)) }

  private func key(_ folder: String) -> String { "editor.sentComments.\(origin).\(folder)" }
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
