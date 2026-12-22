#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- SwiftUI keeps an accessibility tree up to date in a process once a client has asked for it
  /// Where the controls the bench clicks are, in window points. The `locate` script finds them by name in a launch of
  /// its own, so no launch that measures has an accessibility tree to keep up to date. `-VisorBenchMap` names the file
  /// it was written to.
  struct BenchMap: Codable {
    struct Chat: Codable {
      let key: String
      let title: String
      let point: CGPoint
    }

    var rail: [String: CGPoint] = [:]
    var chats: [Chat] = []
    var chatsHeading = CGPoint.zero

    static func load() throws -> BenchMap {
      guard let path = UserDefaults.standard.string(forKey: "VisorBenchMap") else {
        throw BenchFailure("-VisorBenchMap names no file.")
      }

      return try JSONDecoder().decode(BenchMap.self, from: Data(contentsOf: URL(filePath: path)))
    }

    func report() throws -> Any { try JSONSerialization.jsonObject(with: JSONEncoder().encode(self)) }
  }

  extension BenchScript {
    static let chatsClicked = 5

    var railPlaces: [Place] {
      PlaceStore.shared.rail(app.dashboard?.sidebar, reachable: app.reachable).flatMap(\.self).filter { $0 != .sites }
    }

    func locate(_ finder: BenchFinder) async throws -> BenchMap {
      let rail = 0...CGFloat(SidebarPanel.railEdge)
      let sidebar = CGFloat(SidebarPanel.railEdge)...CGFloat(drawers.navigationShown)
      var map = BenchMap()

      for place in railPlaces {
        map.rail[place.rawValue] = try await point(of: place.title, within: rail, by: .find, finder)
      }

      try await show(Place.chats.path)
      try await rest(1)
      map.chatsHeading = try await point(of: "Chats", within: sidebar, by: .text, finder)

      let keys = app.dashboard?.sections?.first { $0.id == Dashboard.Section.chats }?.keys ?? []

      for chat in keys.compactMap({ app.conversation($0) }) where map.chats.count < Self.chatsClicked {
        guard let found = try await finder.element(named: chat.summary, within: sidebar, by: .text) else { continue }

        map.chats.append(
          BenchMap.Chat(key: chat.key, title: chat.summary, point: CGPoint(x: found.midX, y: found.midY)))
      }

      guard map.chats.count == Self.chatsClicked else {
        throw BenchFailure("The sidebar shows \(map.chats.count) of the demo's \(keys.count) chats.")
      }

      return map
    }

    private func point(
      of name: String, within xs: ClosedRange<CGFloat>, by how: BenchFinder.How, _ finder: BenchFinder
    ) async throws -> CGPoint {
      for _ in 0..<5 {
        if let found = try await finder.element(named: name, within: xs, by: how) {
          return CGPoint(x: found.midX, y: found.midY)
        }

        try await rest(0.5)
      }

      throw BenchFailure("The sidebar has no \(name).")
    }
  }
#endif
