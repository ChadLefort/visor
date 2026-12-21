#if DEBUG
  import AppKit
  import VisorKit
  import WebKit

  extension EditorCheckRun {
    func openFromTree(_ path: String, in given: CodeSession? = nil) async throws {
      let session = given ?? self.session
      var folder = ""

      for part in path.split(separator: "/").dropLast() {
        folder = folder.isEmpty ? String(part) : "\(folder)/\(part)"

        if !session.browsing.open.contains(folder) {
          let opened = folder

          try await clickRow(opened, in: session)
          try await frames.until("A click on the folder \(opened) didn't open it.", within: 5) {
            session.browsing.open.contains(opened)
          }
        }
      }

      try await clickRow(path, in: session)
      try await frames.until("A click on \(path) in the tree didn't open it.", within: 15) {
        session.editor.active == path
      }
    }

    func typeAndSave(_ path: String) async throws {
      try await openFromTree(path)

      guard let folder = session.directory?.path else { throw BenchFailure("Code shows no folder.") }

      let file = URL(filePath: folder).appending(path: path)
      let before = try String(contentsOf: file, encoding: .utf8)
      let read = { (try? String(contentsOf: file, encoding: .utf8)) ?? "" }
      let vim = Keyboard.shared.preferences.vim

      try await focusEditor()

      if vim {
        await input.press("Escape")
        await input.press("i")
      }

      await input.type("visor")

      if vim { await input.press("Escape") }

      await input.press("s", .command)
      try await frames.until("Typing and ⌘S didn't reach \(path) on disk.", within: 10) {
        read() != before && read().contains("visor")
      }

      if vim { await input.press("u") } else { await input.press("z", .command) }

      await input.press("s", .command)
      try await frames.until("Undoing and ⌘S didn't put \(path) back.", within: 10) { read() == before }
    }

    func switchTabs(_ paths: [String]) async throws {
      for path in paths {
        guard let tab = try await tab(path) else { throw BenchFailure("The tab strip has no tab for \(path).") }

        await input.click(at: tab)
        try await frames.until("A click on the \(path) tab didn't show it.", within: 10) {
          self.session.editor.active == path
        }
        try await probe.visible(session, showing: path)
      }
    }

    func appKey(
      _ key: String, _ modifiers: NSEvent.ModifierFlags, until shown: @escaping () -> Bool,
      then closed: @escaping () -> Bool
    ) async throws {
      try await focusEditor()
      await input.press(key, modifiers)
      try await frames.until("The key didn't open what the app owns.", within: 5) {
        shown() && !(self.app.paletteOpen && self.session.editor.dialog)
      }
      await input.press("Escape")
      try await frames.until("Escape didn't close it.", within: 5, closed)
    }

    func paneKeys() async throws {
      try await focusEditor()
      await input.press("h", .control)
      try await frames.until("Ctrl+H left the keys with \(responder).", within: 5) {
        PaneFocus.inSidebar(in: self.window)
      }
      await input.press("l", .control)
      try await frames.until("Ctrl+L left the keys with \(responder).", within: 5) {
        self.editorHasKeys(self.session)
      }
    }

    func leader() async throws {
      guard Keyboard.shared.preferences.vim else { return }

      try await focusEditor()
      await input.press("Escape")
      await input.press("Space")
      await input.press("Space")
      try await frames.until("Space Space didn't open Find file.", within: 5) { self.session.editor.dialog }
      await input.press("Escape")
      try await frames.until("Escape didn't close Find file.", within: 5) { !self.session.editor.dialog }
    }

    func backAndForward() async throws {
      try await switchTabs(["web/src/App.tsx"])
      try await focusEditor()
      await input.press("o", .control)
      try await rest(1)
      await input.press("i", .control)
      try await settled(on: "web/src/App.tsx")
    }

    func swipe() async throws {
      HistorySwipe.shared.navigate(.back, app: app)
      try await rest(1)
      HistorySwipe.shared.navigate(.forward, app: app)
      try await settled(on: "web/src/App.tsx")
    }

    func resize() async throws {
      let start = window.frame

      window.setFrame(
        NSRect(x: start.minX, y: start.minY, width: start.width - 360, height: start.height - 120), display: true)
      try await rest(0.8)
      try await probe.visible(session, showing: session.editor.active)
      window.setFrame(start, display: true)
      try await rest(0.8)
    }

    func toggleSidebar() async throws {
      for _ in 0..<2 {
        let shown = Keyboard.shared.sidebarShown

        try await focusEditor()
        await input.press("e", .command)
        try await frames.until("⌘E in the editor didn't toggle the sidebar.", within: 5) {
          Keyboard.shared.sidebarShown != shown
        }
        try await rest(0.8)
        try await probe.visible(session, showing: session.editor.active)
      }
    }

    func switchPlaces() async throws {
      try await railTo(.chats)
      try await railTo(.code)
    }

    func codeInPane(_ path: String) async throws {
      let store = PaneStore.shared

      guard let pane = store.open(.right, beside: store.shown.focused) else {
        throw BenchFailure("Visor didn't split the pane.")
      }

      store.models[pane]?.show(Place.code.path, among: app.tabs)

      let inPane = CodeSession.of(pane)

      try await frames.until("Code in the pane didn't load.", within: 30) {
        inPane.editor.ready && !inPane.visibleRows.isEmpty
      }
      try await openFromTree(path, in: inPane)
      try await probe.visible(inPane, showing: path)
      store.close(pane)
      try await rest(1)
    }

    func clicksReach(showing path: String) async throws {
      let folder = "styles"
      let open = session.browsing.open.contains(folder)

      for expected in [!open, open] {
        try await clickRow(folder, in: session)
        try await frames.until("A click on the tree's \(folder) folder didn't reach it.", within: 5) {
          self.session.browsing.open.contains(folder) == expected
        }
      }

      try await railTo(.home)
      try await railTo(.code)
      try await settled(on: path)
      try await probe.visible(session, showing: path)
    }

    func railTo(_ place: Place) async throws {
      guard let tile = try await element(named: place.title, within: 0...90) else {
        throw BenchFailure("The rail has no \(place.title) tile.")
      }

      await input.click(at: tile.center)
      try await frames.until("A click on the rail's \(place.title) didn't show it.", within: 5) {
        self.app.shownTab == place
      }

      if place == .code {
        try await frames.until("Code didn't load.", within: 30) {
          self.session.editor.ready && !self.session.visibleRows.isEmpty
        }
      }
    }

    func rest(_ seconds: Double) async throws { try await Task.sleep(for: .seconds(seconds)) }

    private func settled(on path: String) async throws {
      try await frames.until("Code didn't come back to \(path).", within: 10) {
        self.app.shownTab == .code && self.session.editor.active == path
      }
      try await rest(0.6)
    }

    private func focusEditor() async throws {
      guard let web = session.shownWebView else { throw BenchFailure("Code has no web view.") }

      window.makeFirstResponder(web)
      try await frames.until("The editor didn't take the keys.", within: 3) { self.editorHasKeys(self.session) }
    }

    private func editorHasKeys(_ session: CodeSession) -> Bool {
      guard let web = session.shownWebView, let view = window.firstResponder as? NSView else { return false }

      return view === web || view.isDescendant(of: web)
    }

    private var responder: String { window.firstResponder.map { "\(type(of: $0))" } ?? "nothing" }

    private func clickRow(_ path: String, in session: CodeSession) async throws {
      guard let row = session.visibleRows.firstIndex(where: { $0.path == path }) else {
        throw BenchFailure("The tree has no row for \(path).")
      }

      guard let table = tree(of: session) else {
        throw BenchFailure("No list in the window has the tree's \(session.visibleRows.count) rows.")
      }

      table.scrollRowToVisible(row)
      await frames.next()
      await input.click(table.rect(ofRow: row), in: table)
    }

    // oxlint-disable-next-line visor/comments -- AppKit hosts a SwiftUI List in an NSTableView
    /// The table AppKit draws a session's tree in: the one with its rows, nearest the left of its editor.
    private func tree(of session: CodeSession) -> NSTableView? {
      let editor = session.shownWebView.map { $0.convert($0.bounds, to: nil).minX } ?? .infinity

      return tables(under: window.contentView)
        .filter { table in
          table.numberOfRows == session.visibleRows.count && !table.isHiddenOrHasHiddenAncestor
            && !table.visibleRect.isEmpty && table.convert(table.bounds, to: nil).minX < editor
        }
        .max { $0.convert($0.bounds, to: nil).minX < $1.convert($1.bounds, to: nil).minX }
    }

    private func tables(under view: NSView?) -> [NSTableView] {
      guard let view else { return [] }

      return ((view as? NSTableView).map { [$0] } ?? []) + view.subviews.flatMap(tables)
    }

    // oxlint-disable-next-line visor/comments -- EditorTab's help names the file's folder and name, which is its path
    /// A tab, by the help its button carries, which is the file's path.
    private func tab(_ path: String) async throws -> CGPoint? {
      guard let web = session.shownWebView else { return nil }

      let editor = web.convert(web.bounds, to: nil)

      return try await element(named: path, within: editor.minX...editor.maxX)?.center
    }
  }
#endif
