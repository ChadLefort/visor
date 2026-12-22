#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- SwiftUI's sidebar List gives each section's header a table row of its own
  /// Where the rail's tiles and the sidebar's rows are, in window points: the places and rows the app lists, matched
  /// to the rail's scroll view and the list's table. A list that doesn't have the rows the app says fails the step.
  extension BenchScript {
    static let chatsClicked = 5
    private static let headingInset: CGFloat = 40

    private var column: ClosedRange<CGFloat> {
      CGFloat(SidebarPanel.railEdge)...CGFloat(drawers.navigationShown)
    }

    private var groups: [SidebarGroup] {
      SidebarGroup.all(app.dashboard, needs: app.live.needs, scope: .chats)
    }

    var listedChats: [SidebarRow] {
      groups.first { $0.id == Dashboard.Section.chats }?.rows ?? []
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

    func chatPoints() async throws -> [(chat: SidebarRow, point: CGPoint)] {
      let table = try await sidebarTable()
      let shown = table.convert(table.visibleRect, to: nil)
      let first = try chatsHeadingRow() + 1
      let points = listedChats.enumerated().map { index, chat in
        let row = table.convert(table.rect(ofRow: first + index), to: nil)

        return (chat: chat, point: CGPoint(x: row.midX, y: row.midY))
      }
      .filter { shown.contains($0.point) }

      guard points.count >= Self.chatsClicked else {
        throw BenchFailure("The sidebar shows \(points.count) of the demo's \(listedChats.count) chats.")
      }

      return Array(points.prefix(Self.chatsClicked))
    }

    // oxlint-disable-next-line visor/comments -- the heading's tap area ends with its title, short of the row's middle
    /// The chats' heading, over its title, as the rest of its row takes no click.
    func chatsHeading() async throws -> (table: NSTableView, point: CGPoint) {
      let table = try await sidebarTable()
      let row = table.convert(table.rect(ofRow: try chatsHeadingRow()), to: nil)

      return (table, CGPoint(x: row.minX + Self.headingInset, y: row.midY))
    }

    private func chatsHeadingRow() throws -> Int {
      guard let at = groups.firstIndex(where: { $0.id == Dashboard.Section.chats }) else {
        throw BenchFailure("The sidebar lists no chats.")
      }

      return groups[..<at].reduce(0) { $0 + 1 + $1.rows.count }
    }

    private func sidebarTable() async throws -> NSTableView {
      let archived = (app.dashboard?.archivedCount ?? 0) > 0
      let unfolded = archived && UserDefaults.standard.bool(forKey: "sidebar.archived.open")
      let tables = { BenchWindow.tables(in: self.window, within: self.column) }
      let listed = { self.groups.reduce(archived ? 1 : 0) { $0 + 1 + $1.rows.count } }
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
