import SwiftUI
import VisorKit
import WebKit

/// The editor page as the app drives it, through the page's own protocol (`code/phone-protocol.ts`):
/// whether it's ready and has a selection, running its commands and calling its methods, the
/// comments on the open file and the open files.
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
  @ObservationIgnored private weak var web: WKWebView?
  @ObservationIgnored private var kept: SentComments?
  // The page's sent comments are saved only once what was saved before is back in it, or an empty
  // page would write over them.
  @ObservationIgnored private var seeded = false

  init(folder: String) {
    self.folder = folder
  }

  /// Opens the page in `web`, signed in as `client` is.
  func load(_ url: URL, in web: EditorWKWebView, client: VisorClient) {
    self.web = web
    web.editor = self
    kept = SentComments(origin: client.server.origin.absoluteString)

    let request = URLRequest(url: url)

    guard let cookie = client.webCookie(for: url) else {
      web.load(request)

      return
    }

    web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { web.load(request) }
  }

  func receive(_ message: EditorMessage) {
    switch message {
    case .ready: pageReady()
    case .selection(let selected): self.selected = selected
    case .comments(let report): received(report)
    case .compose(let request): composing = request
    case .open(let ids): open(ids)
    case .tabs(let report):
      guard report.folder == folder else { return }

      tabs = report.tabs
      active = report.active
    case .log(let text):
      #if DEBUG
        logs.append(text)
      #endif
    }
  }

  func run(_ command: EditorCommand) {
    Task { _ = try? await call(.run, command.rawValue) }
  }

  private func pageReady() {
    ready = true

    Task {
      if let saved = kept?.load(folder), let sent = try? JSONSerialization.jsonObject(with: saved) {
        _ = try? await call(.seed, ["folder": folder, "sent": sent])
      }

      seeded = true
    }
  }

  private func received(_ report: CodeCommentReport) {
    guard report.folder == folder else { return }

    threads = report.threads.ordered()

    if seeded, let data = try? JSONEncoder().encode(report.kept) { kept?.save(data, for: folder) }
  }

  /// Shows an open file, closes one (the page asks first about unsaved changes), or closes the rest.
  func openTab(_ path: String) { tabCall(.openTab, path) }

  func closeTab(_ path: String) { tabCall(.closeTab, path) }

  func closeOtherTabs(_ path: String) { tabCall(.closeOtherTabs, path) }

  private func tabCall(_ method: EditorMethod, _ path: String) {
    Task { _ = try? await call(method, ["path": path]) }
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

/// The owner's sent comments in each folder of a Visor, which the editor's page would lose with its
/// screen, since its storage doesn't outlive it.
private struct SentComments {
  let origin: String

  func load(_ folder: String) -> Data? { UserDefaults.standard.data(forKey: key(folder)) }

  func save(_ data: Data, for folder: String) { UserDefaults.standard.set(data, forKey: key(folder)) }

  private func key(_ folder: String) -> String { "editor.sentComments.\(origin).\(folder)" }
}

/// The editor's web view, whose edit menu adds the page's own actions on a selection.
final class EditorWKWebView: WKWebView {
  weak var editor: EditorBridge?

  override func buildMenu(with builder: any UIMenuBuilder) {
    super.buildMenu(with: builder)

    guard builder.system == .context else { return }

    let actions = [EditorCommand.comment, .explain, .fix].map { command in
      UIAction(title: command.title, image: UIImage(systemName: command.symbol)) { [weak self] _ in
        self?.editor?.run(command)
      }
    }

    builder.insertSibling(UIMenu(title: "Visor", options: .displayInline, children: actions), beforeMenu: .standardEdit)
  }
}
