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

    // oxlint-disable-next-line visor/comments -- a sealed demo refuses a save whose held settings come back reordered
    /// Saves Edit files in Visor on the server as another device would, with the settings exactly as the server sent
    /// them, which a sealed demo needs.
    func editInApp(_ on: Bool) async throws {
      let script = """
        const read = await fetch('/api/settings').then((response) => response.json());
        const settings = { ...read.settings, editor: { ...read.settings.editor, inApp: on } };
        const saved = await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ revision: read.revision, settings }),
        });
        return saved.status;
        """
      let status = try await session.shownWebView?.callAsyncJavaScript(
        script, arguments: ["on": on], contentWorld: .page)

      guard (status as? Int) == 200 else {
        throw BenchFailure("Saving Edit files in Visor answered \(status ?? "nothing").")
      }
    }

    /// With the file open, turns Edit files in Visor off, as another device would, and types: the open editor must
    /// keep the file as it is. Then turns it on and types and saves, all without the page loading again.
    func editLive(_ path: String) async throws {
      guard let web = session.shownWebView else { throw BenchFailure("Code has no web view.") }

      let page = { (script: String) in
        (try? await web.callAsyncJavaScript(script, contentWorld: .page)) as? String ?? ""
      }
      let text = "return document.querySelector('.cm-content')?.innerText ?? ''"
      let loads = "return String(window.__editorCheck ?? 0)"

      _ = await page("window.__editorCheck = 1; return ''")
      try await editInApp(false)
      try await rest(1.5)

      let before = await page(text)

      try await focusEditor()

      if Keyboard.shared.preferences.vim {
        await input.press("Escape")
        await input.press("i")
      }

      await input.type("visor")

      if Keyboard.shared.preferences.vim { await input.press("Escape") }

      try await rest(0.5)

      guard await page(text) == before else {
        let stored = await page(
          "return String(JSON.parse(localStorage.getItem('visor:editor:settings') ?? 'null')?.state?.inApp)")
        let saved = await page(
          "return fetch('/api/settings').then((r) => r.json()).then((r) => String(r.settings.editor?.inApp))")

        throw BenchFailure(
          "With Edit files in Visor off, typing still changed the open file (page \(stored), server \(saved)).")
      }

      try await editInApp(true)

      let storedOn = "return String(JSON.parse(localStorage.getItem('visor:editor:settings') ?? 'null')?.state?.inApp)"
      let until = ContinuousClock.now + .seconds(10)

      while await page(storedOn) != "true" {
        guard ContinuousClock.now < until else {
          throw BenchFailure("The page's editor settings never took Edit files in Visor on from the server.")
        }

        try await rest(0.2)
      }

      try await rest(0.5)

      do {
        try await typeAndSave(path)
      } catch {
        let typed = await page(
          "return String((document.querySelector('.cm-content')?.innerText ?? '').includes('visor'))")
        let mode = await page("return document.querySelector('[data-vim]')?.getAttribute('data-vim') ?? 'none'")
        let saying = await page("return document.querySelector('.code-status')?.innerText ?? ''")

        throw BenchFailure("\(error) After turning it on: typed \(typed), mode \(mode), status \(saying).")
      }

      guard await page(loads) == "1" else { throw BenchFailure("The editor page loaded again to take the setting.") }
    }

    /// Shift+H and Shift+L in Vim's normal mode step through the editor's tabs and wrap at the ends, as on the web:
    /// the app leaves them to the editor, unlike Ctrl+H and Ctrl+L.
    func tabKeys() async throws {
      let tabs = session.editor.tabs.map(\.path)

      guard tabs.count > 2, let first = tabs.first, let last = tabs.last else {
        throw BenchFailure("Code has \(tabs.count) tabs, too few to step through.")
      }

      session.open(first)
      try await frames.until("Code didn't show \(first).", within: 5) { self.session.editor.active == first }

      // The keys step the editor's tabs with the keys in the editor and in the tree alike.
      for (key, expected, inTree) in [
        ("h", last, false), ("l", first, true), ("l", tabs[1], false), ("h", first, true),
      ] {
        // The page takes keys once the file it switched to has drawn.
        try await rest(0.6)
        try await focusEditor()
        await input.press("Escape")

        if inTree {
          await input.press("h", .control)
          try await frames.until("Ctrl+H left the keys with \(responder).", within: 5) {
            PaneFocus.inSidebar(in: self.window)
          }
        }

        await input.press(key, .shift)
        try await frames.until(
          "Shift+\(key.uppercased()) \(inTree ? "in the tree" : "in the editor") left \(session.editor.active ?? "nothing") "
            + "active, not \(expected).", within: 5
        ) { self.session.editor.active == expected }
      }
    }

    func switchTabs(_ paths: [String]) async throws {
      for path in paths {
        guard try await tab(path) != nil else { throw BenchFailure("The tab strip has no tab for \(path).") }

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
          && !(CodeFinderState.shared.isOpen && self.session.editor.dialog)
      }
      if app.paletteOpen { app.paletteOpen = false }
      if CodeFinderState.shared.isOpen { CodeFinderState.shared.close() }

      for _ in 0..<3 where !closed() {
        await pageEscape()
        try? await frames.until("", within: 1.5, closed)
      }

      try await frames.until("Escape didn't close it; the keys were with \(responder).", within: 2, closed)
      try await rest(0.6)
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
      try await frames.until("Space Space didn't open Find file.", within: 5) { CodeFinderState.shared.open == .files }
      CodeFinderState.shared.close()
      try await frames.until("Escape didn't close Find file.", within: 5) { !CodeFinderState.shared.isOpen }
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

      let least = window.contentMinSize
      let width = max(start.width - 240, least.width)
      let height = max(start.height - 100, least.height + 60)

      window.setFrame(NSRect(x: start.minX, y: start.maxY - height, width: width, height: height), display: true)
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
      try await railTo(.todos)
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
      guard let folder = session.visibleRows.last(where: { $0.kind == .directory && !$0.path.contains("/") })?.path
      else { throw BenchFailure("The tree shows no folder to click.") }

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
      var found = try await element(named: place.title, within: 0...90)

      // The rail can still be settling in a window that just moved to its display.
      for _ in 0..<4 where found == nil {
        try await rest(0.5)
        found = try await element(named: place.title, within: 0...90)
      }

      guard let tile = found else {
        _ = try? await probe.content(in: window.contentView?.bounds ?? .zero)

        throw BenchFailure(
          "The rail has no \(place.title) tile (window at \(EditorProbe.describe(window.frame)), "
            + "\(NSScreen.screens.count) displays).")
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

    // oxlint-disable-next-line visor/comments -- WebKit passes a queued NSEvent's keys to the page only from the window server
    /// Escape as the page's focused element gets it, for the web finder and palette, which WebKit doesn't hand keys
    /// queued inside the app.
    func pageEscape() async {
      let script = """
        // A dialog that hasn't moved focus into itself yet still closes on an Escape inside it.
        const dialog = document.querySelector('[role="dialog"]');
        const active = document.activeElement ?? document.body;
        const target = dialog && !dialog.contains(active) ? (dialog.querySelector('input') ?? dialog) : active;
        for (const type of ['keydown', 'keyup']) {
          target.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        }
        """

      _ = try? await session.shownWebView?.callAsyncJavaScript(script, contentWorld: .page)
      try? await Task.sleep(for: .milliseconds(200))
    }

    private func settled(on path: String) async throws {
      try await frames.until(
        "Code didn't come back to \(path): \(app.shownTab.title) shows, the editor \(session.editor.active ?? "nothing"), history \(PaneStore.shared.active.history.back.count) back and \(PaneStore.shared.active.history.forward.count) forward.",
        within: 10
      ) {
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
        throw BenchFailure("No list in the window sits left of the editor.")
      }

      guard row < table.numberOfRows else {
        throw BenchFailure("The tree's list has \(table.numberOfRows) rows, not \(session.visibleRows.count).")
      }

      // A row still sliding from the last folder opening or closing can be missed, so it's looked for again.
      for _ in 0..<3 {
        table.scrollRowToVisible(row)
        await frames.next()

        let point = table.convert(table.rect(ofRow: row), to: nil)

        guard let hit = window.contentView?.superview?.hitTest(CGPoint(x: point.midX, y: point.midY)),
          hit === table || hit.isDescendant(of: table)
        else { throw BenchFailure("Something covers the tree's row for \(path).") }

        // oxlint-disable-next-line visor/comments -- a List row ignores clicks an app posts to itself, from inside or out
        // The row takes the press as VoiceOver gives it, which runs the row's own action: no click an app can post,
        // from inside it or another process, makes a SwiftUI List row select.
        if try await element(
          named: path, within: point.minX...point.maxX, ys: (point.minY - 12)...(point.maxY + 12), press: true)
          != nil
        {
          return
        }

        try await rest(0.4)
      }

      throw BenchFailure("The tree's row for \(path) didn't take a press.")
    }

    // oxlint-disable-next-line visor/comments -- AppKit hosts a SwiftUI List in an NSTableView
    /// The table AppKit draws a session's tree in: the one with its rows, nearest the left of its editor.
    private func tree(of session: CodeSession) -> NSTableView? {
      let editor = session.shownWebView.map { $0.convert($0.bounds, to: nil).minX } ?? .infinity

      return tables(under: window.contentView)
        .filter { table in
          !table.isHiddenOrHasHiddenAncestor && !table.visibleRect.isEmpty
            && table.convert(table.bounds, to: nil).minX < editor && reaches(table)
        }
        .max { $0.convert($0.bounds, to: nil).minX < $1.convert($1.bounds, to: nil).minX }
    }

    /// Whether a click in the middle of what `view` shows lands on it, which a place kept behind the shown one fails.
    private func reaches(_ view: NSView) -> Bool {
      let shown = view.convert(view.visibleRect, to: nil)

      guard let hit = window.contentView?.superview?.hitTest(CGPoint(x: shown.midX, y: shown.midY)) else {
        return false
      }

      return hit === view || hit.isDescendant(of: view)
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

      return try await element(named: path, within: editor.minX...(editor.maxX + 4000), press: true)?.center
    }
  }
#endif
