import SwiftUI
import VisorKit
import WebKit

@Observable
final class EditorBridge {
  let folder: String
  let menu: [EditorCommand]
  var ready = false
  var selected = false
  /// Why the page didn't load, which otherwise leaves the screen blank.
  var problem: String?
  var threads: [CodeThread] = []
  var composing: CodeCommentRequest?
  var reading: String?
  var listing = false
  var tabs: [EditorTabsReport.Tab] = []
  var active: String?
  var changes: DiffChangesReport?
  var commit: GitCommitReport?
  var gitFile: GitFileReport?
  var drafts = 0
  /// A comparison to make once the page has loaded and says what it shows.
  @ObservationIgnored private var comparing: String?
  #if DEBUG
    var logs: [String] = []
  #endif
  @ObservationIgnored private weak var web: WKWebView?

  init(folder: String, menu: [EditorCommand]) {
    self.folder = folder
    self.menu = menu
  }

  func load(_ url: URL, in web: EditorWKWebView, client: VisorClient) {
    self.web = web
    web.editor = self

    let request = URLRequest(url: url)

    guard let cookie = client.webCookie(for: url) else {
      web.load(request)

      return
    }

    web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { web.load(request) }
  }

  func receive(_ message: EditorMessage) {
    switch message {
    case .ready: ready = true
    case .selection(let selected): self.selected = selected
    case .comments(let report): received(report)
    case .compose(let request): composing = request
    case .open(let ids): open(ids)
    case .tabs(let report):
      guard report.folder == folder else { return }

      tabs = report.tabs
      active = report.active
    case .changes(let report): received(report)
    case .commit(let report): commit = report
    case .gitFile(let report): gitFile = report
    case .review(let drafts): self.drafts = drafts
    case .log(let text):
      #if DEBUG
        logs.append(text)
      #endif
    }
  }

  func run(_ command: EditorCommand) {
    Task { _ = try? await call(.run, command.rawValue) }
  }

  private func received(_ report: DiffChangesReport) {
    changes = report

    guard let scope = comparing else { return }

    comparing = nil
    if report.scope != scope { compare(scope) }
  }

  private func received(_ report: CodeCommentReport) {
    guard report.folder == folder else { return }

    threads = report.threads.ordered()
  }

  func openTab(_ path: String) { tabCall(.openTab, path) }

  func closeTab(_ path: String) { tabCall(.closeTab, path) }

  func closeOtherTabs(_ path: String) { tabCall(.closeOtherTabs, path) }

  func showFile(_ path: String) { tabCall(.showFile, path) }

  private func tabCall(_ method: EditorMethod, _ path: String) {
    Task { _ = try? await call(method, ["path": path]) }
  }

  func compare(_ scope: String) {
    Task { _ = try? await call(.scope, scope) }
  }

  /// Waits for the page to say what it shows; it only answers `scope` after that.
  func compareOnceLoaded(_ scope: String) {
    comparing = scope
  }

  func showSide(_ side: String) {
    Task { _ = try? await call(.side, side) }
  }

  func sendReview() async throws {
    try await call(.sendReview)
  }

  func refresh() async {
    _ = try? await call(.refresh)
  }

  private func open(_ ids: [String]) {
    if ids.count == 1 { reading = ids.first } else if !ids.isEmpty { listing = true }
  }

  /// Asks the page, with arguments rather than script text, so nothing written can run.
  @discardableResult
  func call(_ method: EditorMethod, _ input: Any = [String: Any]()) async throws -> Any? {
    guard let web else { throw VisorError(status: 0, message: "The editor isn't open.") }

    return try await web.callAsyncJavaScript(
      "return await window.visorPhone[method](input)", arguments: ["method": method.rawValue, "input": input],
      contentWorld: .page)
  }
}

extension EditorCommand {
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

final class EditorWKWebView: WKWebView {
  weak var editor: EditorBridge?

  override func buildMenu(with builder: any UIMenuBuilder) {
    super.buildMenu(with: builder)

    guard builder.system == .context, let menu = editor?.menu, !menu.isEmpty else { return }

    let actions = menu.map { command in
      UIAction(title: command.title, image: UIImage(systemName: command.symbol)) { [weak self] _ in
        self?.editor?.run(command)
      }
    }

    builder.insertSibling(UIMenu(title: "Visor", options: .displayInline, children: actions), beforeMenu: .standardEdit)
  }
}

extension View {
  /// What tours wait on in debug builds: the page log, the hosted flag, and thread states like "threads 2-open".
  func bridgeProbes(_ editor: EditorBridge) -> some View {
    #if DEBUG
      overlay(alignment: .topLeading) {
        Text(editor.logs.joined(separator: " | ")).font(.system(size: 1)).opacity(0.01).accessibilityIdentifier(
          "editor-log")

        if editor.ready { Text("ready").font(.system(size: 1)).opacity(0.01).accessibilityIdentifier("editor-ready") }

        Text(
          "threads "
            + editor.threads.map { "\($0.count)-\($0.isResolved ? "resolved" : "open")" }.joined(separator: ",")
        )
        .font(.system(size: 1)).opacity(0.01).accessibilityIdentifier("editor-threads")
      }
    #else
      self
    #endif
  }
}
