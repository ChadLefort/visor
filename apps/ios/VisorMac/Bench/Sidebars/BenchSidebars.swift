#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    // oxlint-disable-next-line visor/comments -- the demo's --long-lists seeds the archived chats, tickets, pull requests and files these scroll
    /// The sidebar's lists, long ones from the demo's `--long-lists`, scrolled with the wheel.
    static func sidebars(_ script: BenchScript) -> [BenchStep] {
      let unfolded = { (place: Place) in
        {
          UserDefaults.standard.set(true, forKey: "sidebar.archived.open")
          try await showing(script, place.path)()
        }
      }
      let streaming = {
        try await showing(script, Place.chats.path)()
        try await script.streamChats()
      }

      return [Place.work, .chats, .jira, .github].map { place in
        BenchStep("scroll \(place.rawValue) sidebar", prepare: unfolded(place)) { try await script.scrollSidebar() }
      } + [
        BenchStep("scroll file tree", prepare: script.openTree) { try await script.scrollSidebar() },
        BenchStep("fold and unfold group", .settling(), prepare: showing(script, Place.chats.path)) {
          try await script.foldGroup()
        },
        BenchStep("scroll sidebar while chats stream", prepare: streaming) {
          try await script.whileChatsStream { try await script.scrollSidebar() }
        },
        BenchStep("sidebar while chats stream", prepare: streaming) {
          try await script.whileChatsStream { await script.frames.sample { $0 < 3 } }
        },
      ]
    }
  }

  extension BenchScript {
    private static let streaming = 3

    func scrollSidebar() async throws -> BenchSample {
      let list = try await settledList { [window, drawers] in
        BenchWindow.sideList(in: window, within: CGFloat(SidebarPanel.railEdge)...CGFloat(drawers.navigationShown))
      }
      let distance = min(BenchWindow.room(list), Self.fast)

      return try await wheel(list, for: distance / Self.fast, speed: Self.fast)
    }

    func openTree() async throws {
      _ = try await codeFiles()

      let session = CodeSession.focused

      while let folder = session.visibleRows.first(where: { $0.kind == .directory && !$0.isOpen }) {
        session.toggle(folder.path)
        try await frames.until("\(folder.path) didn't open.", within: 10) {
          session.visibleRows.first { $0.path == folder.path }?.isOpen == true
        }
      }
    }

    func foldGroup() async throws -> BenchSample {
      let heading = try BenchMap.load().chatsHeading
      let table = {
        BenchWindow.tables(in: self.window).first { table in
          table.convert(table.visibleRect, to: nil).contains(heading)
        }
      }

      guard let open = table()?.numberOfRows else { throw BenchFailure("The sidebar has no list at its heading.") }

      let folded = try await click(
        "Folding Chats", [BenchClick(point: heading) { (table()?.numberOfRows ?? open) < open }], shown: { true })

      try await rest(0.4)

      let unfolded = try await click(
        "Unfolding Chats", [BenchClick(point: heading) { table()?.numberOfRows == open }], shown: { true })

      return folded + unfolded
    }

    func streamChats() async throws {
      for chat in try BenchMap.load().chats.suffix(Self.streaming) { try await restartStream(chat.key) }
    }

    func whileChatsStream(_ step: () async throws -> BenchSample) async throws -> BenchSample {
      let sample = try await step()
      let ended = try BenchMap.load().chats.suffix(Self.streaming).filter { !streaming($0.key) }

      guard ended.isEmpty else { throw BenchFailure("\(ended.count) chats' replies ended before the step did.") }

      return sample
    }
  }
#endif
