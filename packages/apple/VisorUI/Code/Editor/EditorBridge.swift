import SwiftUI
import VisorKit
import WebKit

@Observable
final class EditorBridge {
  var directory: String
  let menu: [EditorCommand]
  var ready = false
  var selected = false
  var dialog = false
  var problem: String?
  var threads: [CodeThread] = []
  var conversations: [CodeConversation] = []
  var composing: CodeCommentRequest?
  var reading: String?
  var listing = false
  var tabs: [EditorTabsReport.Tab] = []
  var tabsReported = false
  var active: String?
  var changes: DiffChangesReport?
  var commit: GitCommitReport?
  var gitFile: GitFileReport?
  var drafts = 0
  var unavailable: EditorUnavailable?
  var history: EditorHistory?
  @ObservationIgnored var reveal: (String) -> Void = { _ in }
  @ObservationIgnored private var origin: URL?
  @ObservationIgnored var appKey: (String) -> Void = { _ in }
  @ObservationIgnored private var comparing: String?
  #if DEBUG
    var logs: [String] = []
  #endif
  @ObservationIgnored private weak var web: WKWebView?
  @ObservationIgnored private var following: Task<Void, Never>?

  init(directory: String, menu: [EditorCommand]) {
    self.directory = directory
    self.menu = menu
  }

  func load(_ url: URL, in web: WKWebView, client: VisorClient) {
    self.web = web
    origin = client.server.origin
    ready = false
    history = nil
    if let changes { comparing = changes.scope }
    followTheme()

    let request = URLRequest(url: url.appending(queryItems: [.init(name: "theme", value: ThemeStore.shared.theme.id)]))

    guard let cookie = client.webCookie(for: url) else {
      web.load(request)

      return
    }

    web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { web.load(request) }
  }

  private func followTheme() {
    following?.cancel()
    following = Task { [weak self] in
      for await theme in Observations({ ThemeStore.shared.theme.id }) {
        guard let self, !Task.isCancelled else { return }

        if ready { await wear(theme) }
      }
    }
  }

  private func wear(_ theme: String) async {
    _ = try? await call(.theme, theme)
  }

  func receive(_ message: EditorMessage) {
    switch message {
    case .ready:
      ready = true
      problem = nil
      Task { await wear(ThemeStore.shared.theme.id) }
    case .selection(let selected): self.selected = selected
    case .dialog(let open): dialog = open
    case .comments(let report): received(report)
    case .compose(let request): composing = request
    case .open(let ids): open(ids)
    case .snippet(let snippet): WaitingSnippets.shared.add([snippet], on: origin)
    case .reveal(let place): if place.folder == directory { reveal(place.path) }
    case .tabs(let report):
      guard report.folder == directory else {
        CodeLog.error("tabs for \(report.folder) while showing \(directory)")

        return
      }

      tabs = report.tabs
      tabsReported = true
      problem = nil
      active = report.active

      if unavailable?.path != report.active { unavailable = nil }
    case .changes(let report): received(report)
    case .commit(let report): commit = report
    case .gitFile(let report): gitFile = report
    case .review(let drafts): self.drafts = drafts
    case .unavailable(let file):
      guard file.folder == directory else { return }

      unavailable = file
    case .history(let history): if history.folder == directory { self.history = history }
    case .key(let action): appKey(action)
    case .log(let text):
      CodeLog.pageLog(text)
      #if DEBUG
        logs.append(text)
      #endif
    }
  }

  func run(_ command: EditorCommand) {
    #if os(macOS)
      if let web { web.window?.makeFirstResponder(web) }
    #endif

    Task { _ = try? await call(.run, command.rawValue) }
  }

  private func received(_ report: DiffChangesReport) {
    changes = report

    guard let scope = comparing else { return }

    comparing = nil
    if report.scope != scope { compare(scope) }
  }

  private func received(_ report: CodeCommentReport) {
    guard report.folder == directory else { return }

    threads = report.threads.ordered()
    conversations = report.conversations ?? []
  }

  func openTab(_ path: String) {
    unavailable = nil
    tabCall(.openTab, path)
  }

  func opens(_ path: String, line: Int? = nil) async -> Bool {
    unavailable = nil

    var input: [String: Any] = ["path": path]

    if let line, line > 0 { input["line"] = line }

    do {
      return try await call(.openTab, input) as? Bool != false
    } catch {
      return false
    }
  }

  func closeTab(_ path: String) { tabCall(.closeTab, path) }

  func closeOtherTabs(_ path: String) { tabCall(.closeOtherTabs, path) }

  func showFile(_ path: String) { tabCall(.showFile, path) }

  func scroll(by motion: VimMotion, count: Int) {
    Task { _ = try? await call(.scroll, ["motion": motion.rawValue, "count": count]) }
  }

  func scrollsSideways(at point: CGPoint, towardsStart: Bool) async -> Bool {
    let input: [String: Any] = ["x": point.x, "y": point.y, "towards": towardsStart ? "start" : "end"]

    return (try? await call(.scrollsSideways, input)) as? Bool != false
  }

  func switchFolder(_ folder: String, file: String?, line: Int? = nil) async -> Bool {
    directory = folder
    tabs = []
    active = nil
    threads = []
    selected = false
    composing = nil
    reading = nil
    listing = false
    unavailable = nil
    history = nil
    tabsReported = false

    var input: [String: Any] = ["folder": folder]

    if let file { input["file"] = file }

    if let line, line > 0 { input["line"] = line }

    do {
      _ = try await call(.openFolder, input)

      return true
    } catch {
      return false
    }
  }

  private func tabCall(_ method: EditorMethod, _ path: String) {
    Task { _ = try? await call(method, ["path": path]) }
  }

  func compare(_ scope: String) {
    Task { _ = try? await call(.scope, scope) }
  }

  func compareOnceLoaded(_ scope: String) {
    comparing = scope
  }

  func showSide(_ side: String) {
    Task { _ = try? await call(.side, side) }
  }

  func showLayout(_ layout: String) {
    Task { _ = try? await call(.layout, layout) }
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
    CodeLog.bridgeOut(method, input: input)

    guard let web else {
      let error = VisorError(status: 0, message: "The editor isn't open.")
      CodeLog.bridgeOutError(method, input: input, error: error)
      throw error
    }

    do {
      return try await web.callAsyncJavaScript(
        "return await window.visorPhone[method](input)", arguments: ["method": method.rawValue, "input": input],
        contentWorld: .page)
    } catch {
      CodeLog.bridgeOutError(method, input: input, error: error)
      throw error
    }
  }
}

extension EditorCommand {
  var title: String {
    switch self {
    case .comment: "Comment"
    case .commentFile: "Comment on this file"
    case .explain: "Explain"
    case .fix: "Fix"
    case .definition: "Definition"
    case .findFiles: "Find file"
    case .search: "Search"
    case .save: "Save"
    case .replace: "Replace"
    case .nextTab: "Next tab"
    case .previousTab: "Previous tab"
    case .fileBack: "Previous file"
    case .fileForward: "Next file"
    }
  }

  var symbol: String {
    switch self {
    case .comment: "text.bubble"
    case .commentFile: "plus.bubble"
    case .explain: "questionmark.bubble"
    case .fix: "wrench.adjustable"
    case .definition: "arrow.up.forward.square"
    case .findFiles: "doc.text.magnifyingglass"
    case .search: "text.magnifyingglass"
    case .save: "square.and.arrow.down"
    case .replace: "arrow.left.arrow.right"
    case .nextTab: "chevron.right"
    case .previousTab: "chevron.left"
    case .fileBack: "arrow.left"
    case .fileForward: "arrow.right"
    }
  }
}

extension View {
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
