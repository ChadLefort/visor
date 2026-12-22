import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- a WKWebView takes a moment to build and load, so one is kept ready
/// Each pane's Code session, by pane, plus one warmed before Code first opens: a closed pane's session becomes that
/// spare, so the next pane to open Code finds its editor page already loaded.
extension CodeSession {
  private static var byPane: [PaneID: CodeSession] = [:]
  private static var spare: CodeSession?

  static func of(_ pane: PaneID) -> CodeSession {
    if let found = byPane[pane] { return found }

    let live = PaneStore.shared.models

    for (closed, session) in byPane where live[closed] == nil {
      byPane.removeValue(forKey: closed)

      if spare == nil { spare = session } else { session.resetWebView() }
    }

    let session = spare ?? CodeSession()

    spare = nil
    byPane[pane] = session

    return session
  }

  static func file(in pane: PaneID) -> Route? {
    guard let session = byPane[pane], let directory = session.directory,
      let file = session.editor.active ?? session.pending
    else { return nil }

    return .editor(directory, file)
  }

  static var focused: CodeSession { of(PaneStore.shared.docked.id) }

  private static var all: [CodeSession] { Array(byPane.values) + (spare.map { [$0] } ?? []) }

  static func languagesSeen() async -> [String] {
    var seen = Set<String>()

    for web in all.compactMap(\.shownWebView) {
      seen.formUnion(await EditorLanguagesSeen.read(from: web))
    }

    return seen.sorted()
  }

  static func prewarm(_ client: VisorClient) {
    guard byPane.isEmpty, spare == nil else { return }

    let session = CodeSession()

    spare = session
    Task { await session.warm(client) }
  }

  private func warm(_ client: VisorClient) async {
    await show(nil, file: nil, client: client)

    guard shownWebView == nil, let directory, let url = Self.page(client, directory: directory.path, file: nil) else {
      return
    }

    _ = webView(url: url, client: client, editor: editor, environment: EnvironmentValues()) { _ in }
  }

  #if DEBUG
    static func dumpAll() {
      let entries: [(String, CodeSession)] =
        byPane.map { ("pane:\($0.key)", $0.value) } + (spare.map { [("spare", $0)] } ?? [])

      CodeLog.notice("dump: \(entries.count) session(s)")

      for (label, session) in entries {
        session.dumpState(label: label)
      }
    }
  #endif
}
