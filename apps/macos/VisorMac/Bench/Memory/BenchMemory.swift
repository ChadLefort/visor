#if DEBUG
  import AppKit
  import VisorKit

  // oxlint-disable-next-line visor/comments -- malloc keeps freed pages a while, so a footprint falls only some time after
  /// What hours of use leave behind: chats, panes and tabs opened and closed over and over. The first round warms the
  /// app's caches up, and each reading waits for the footprint to rest.
  extension BenchScript {
    private static let rounds = 10
    private static let restless = 2_000_000.0

    func soak(_ chats: [String]) async throws -> [String: Any] {
      try await useOnce(chats)

      let before = try await restingFootprint()
      var after: [Double] = []

      for _ in 0..<Self.rounds {
        try await useOnce(chats)
        after.append(BenchUsage.footprint)
      }

      return ["before": before, "after": try await restingFootprint(), "rounds": after]
    }

    private func useOnce(_ chats: [String]) async throws {
      let store = PaneStore.shared

      for title in chats { try await open(title) }

      for place in [Place.calendar, .jira, .code, .github] {
        app.show(place.path)
        try await rest(0.4)
      }

      guard store.newTab() != nil, store.open(.right, beside: store.shown.focused) != nil else {
        throw BenchFailure("Visor opened no tab with two panes.")
      }

      app.showConversation("TEST-436")
      try await rest(0.6)

      guard showsFocusedPage() else { throw BenchFailure("The chat in a pane went blank.") }

      store.closeTab(store.shownID)
      try await show([])
      try await rest(0.6)
    }

    func restingFootprint() async throws -> Double {
      var last = BenchUsage.footprint

      for _ in 0..<10 {
        try await rest(3)

        let now = BenchUsage.footprint

        if abs(now - last) < Self.restless { return now }

        last = now
      }

      return last
    }
  }
#endif
