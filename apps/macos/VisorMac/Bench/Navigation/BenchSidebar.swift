#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- SwiftUI's sidebar List gives each section's header a table row of its own
  /// Where the rail's tiles and the sidebar's rows are, in window points: the places and rows the app lists, matched
  /// to the rail's scroll view and the table of Work's sidebar, which lists the demo's project chats. A list that doesn't
  /// have the rows the app says fails the step.
  extension BenchScript {
    static let chatsClicked = 5
    private static let headingInset: CGFloat = 40

    var column: ClosedRange<CGFloat> {
      CGFloat(SidebarPanel.railEdge)...CGFloat(drawers.navigationShown)
    }

    private var groups: [SidebarGroup] {
      let runs = UserDefaults.standard.string(forKey: "sidebar.runs").map(SidebarRuns.init(rawValue:))
      let open: String? =
        if case .conversation(let key)? = PaneStore.shared.sidebar.path.last { key } else { nil }

      return SidebarGroup.all(
        app.dashboard, needs: app.live.needs, scope: .work, runs: runs ?? SidebarRuns(), open: open)
    }

    private var tableRows: [SidebarRow?] { groups.flatMap { [nil] + $0.rows } }

    var listedChats: [SidebarRow] { tableRows.compactMap(\.self).filter(staysPut) }

    private func staysPut(_ row: SidebarRow) -> Bool {
      if case .conversation = row.target { !row.nested && row.runs == nil } else { false }
    }

    func sidebarRow(at point: CGPoint) -> String {
      for table in BenchWindow.tables(in: window, within: column) {
        let row = table.row(at: table.convert(point, from: nil))

        if row >= 0 { return tableRows.indices.contains(row) ? tableRows[row]?.title ?? "a heading" : "row \(row)" }
      }

      return "no sidebar row"
    }

    func railPoints() throws -> [(place: Place, point: CGPoint)] {
      let groups = PlaceStore.shared.rail(app.dashboard?.sidebar, reachable: app.reachable)
      let starts = Set(groups.dropFirst().compactMap(\.first))
      var tiles: [(place: Place, middle: CGFloat)] = []
      var height: CGFloat = 0

      for place in groups.flatMap(\.self) {
        if !tiles.isEmpty { height += PlaceRail.gap }

        if starts.contains(place) { height += PlaceRail.groupGap }

        tiles.append((place, height + RailTile.size.height / 2))
        height += RailTile.size.height
      }

      guard let rail = BenchWindow.scrollers(in: window, within: 0...CGFloat(SidebarPanel.railEdge)).first,
        let document = rail.documentView
      else { throw BenchFailure("The window shows no rail.") }

      guard abs(document.frame.height - height) < 1 else {
        throw BenchFailure(
          "The rail is \(Int(document.frame.height)) pt tall, not the \(Int(height)) its \(tiles.count) places take.")
      }

      return tiles.map { place, middle in
        (place, document.convert(CGPoint(x: document.bounds.midX, y: middle), to: nil))
      }
    }

    // oxlint-disable-next-line visor/comments -- a finished chat nobody opened is listed in Needs you until it's seen
    /// Marks finished chats seen, which moves them from Needs you to their project, so opening one moves no row.
    func seeFinishedChats() async throws {
      guard let client = app.client else { throw BenchFailure("Not connected to the demo.") }

      let unseen = { (self.app.dashboard?.conversations ?? []).filter { $0.unseenCompletion == true } }

      for chat in unseen() {
        if let completion = chat.completion?.id { _ = try await client.markSeen(chat.key, completion: completion) }
      }

      try await frames.until("The demo's finished chats weren't marked seen.", within: 15) {
        unseen().isEmpty && self.listedChats.count >= Self.chatsClicked
      }
      try await rest(0.6)
    }

    func clickedChats() async throws -> [SidebarRow] {
      let chats = try await shownChats().map(\.chat)

      guard chats.count >= Self.chatsClicked else {
        throw BenchFailure("The sidebar shows \(chats.count) of the demo's \(listedChats.count) chats.")
      }

      return Array(chats.prefix(Self.chatsClicked))
    }

    func chatPoint(_ id: String) async throws -> CGPoint {
      guard let shown = try await shownChats().first(where: { $0.chat.id == id }) else {
        throw BenchFailure("The sidebar doesn't show \(id).")
      }

      return shown.point
    }

    private func shownChats() async throws -> [(chat: SidebarRow, point: CGPoint)] {
      let table = try await sidebarTable()
      let shown = table.convert(table.visibleRect, to: nil)

      return tableRows.enumerated().compactMap { index, row in
        guard let row, staysPut(row) else { return nil }

        let frame = table.convert(table.rect(ofRow: index), to: nil)
        let point = CGPoint(x: frame.midX, y: frame.midY)

        return shown.contains(point) ? (row, point) : nil
      }
    }

    // oxlint-disable-next-line visor/comments -- the heading's tap area ends with its title, short of the row's middle
    /// The first project's heading, over its title, as the rest of its row takes no click.
    func projectHeading() async throws -> (table: NSTableView, point: CGPoint) {
      let table = try await sidebarTable()
      let groups = groups

      guard let at = groups.firstIndex(where: { $0.project != nil && !$0.rows.isEmpty }) else {
        throw BenchFailure(
          "Work lists no project with chats, but \(groups.map { "\($0.title): \($0.rows.count)" }.joined(separator: ", "))."
        )
      }

      let heading = groups[..<at].reduce(0) { $0 + 1 + $1.rows.count }
      let row = table.convert(table.rect(ofRow: heading), to: nil)

      return (table, CGPoint(x: row.minX + Self.headingInset, y: row.midY))
    }

    private func sidebarTable() async throws -> NSTableView {
      let archived = (app.dashboard?.archivedCount ?? 0) > 0
      let unfolded = archived && UserDefaults.standard.bool(forKey: "sidebar.archived.open")
      let tables = { BenchWindow.tables(in: self.window, within: self.column) }
      let listed = { self.tableRows.count + (archived ? 1 : 0) }
      let matching = { tables().first { unfolded ? $0.numberOfRows >= listed() : $0.numberOfRows == listed() } }

      do {
        try await frames.until("", within: 10) { matching() != nil }
      } catch {
        throw BenchFailure(
          "The sidebar's lists have \(tables().map(\.numberOfRows)) rows, not the \(listed()) the app lists.")
      }

      guard let table = matching() else { throw BenchFailure("The sidebar's list went away.") }

      return table
    }
  }
#endif
