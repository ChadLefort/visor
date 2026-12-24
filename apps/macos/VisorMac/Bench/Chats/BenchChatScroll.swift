#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func chats(_ script: BenchScript, long: String, heavy: String) -> [BenchStep] {
      [
        BenchStep("scroll while older messages load", prepare: opening(script, long)) {
          try await script.scrollIntoOlder()
        },
        BenchStep("scroll while reply streams", prepare: opening(script, heavy)) {
          try await script.scrollWhileStreaming(heavy)
        },
        BenchStep("tab switch between chats", .settling()) { try await script.switchChatTabs(long, heavy) },
      ]
    }
  }

  extension BenchScript {
    private static let belowOlder: CGFloat = 5000

    func scrollIntoOlder() async throws -> BenchSample {
      guard let list = BenchWindow.transcript(in: window) else {
        throw BenchFailure("No transcript to scroll.")
      }

      list.contentView.scroll(to: CGPoint(x: list.contentView.bounds.minX, y: Self.belowOlder))
      list.reflectScrolledClipView(list.contentView)
      try await rest(1)

      let before = RequestTally.made
      let sample = try await wheel(list, for: 4, speed: -Self.fast, back: false)

      guard RequestTally.made > before else { throw BenchFailure("The chat asked for no older messages.") }

      return sample
    }

    func switchChatTabs(_ first: String, _ second: String) async throws -> BenchSample {
      let store = PaneStore.shared

      if store.workspaces.count < 2 {
        try await open(first)

        guard store.newTab() != nil else { throw BenchFailure("Visor opened no second tab.") }

        try await open(second)
        store.showTab(1)
        try await rest(1)
      }

      return try await switchTabs()
    }

    func scrollWhileStreaming(_ title: String) async throws -> BenchSample {
      let key = try await opened(title)

      try await restartStream(key)

      guard let list = BenchWindow.transcript(in: window) else { throw BenchFailure("No transcript to scroll.") }

      let sample = try await wheel(list, for: 1.5, speed: -Self.fast)

      guard streaming(key) else { throw BenchFailure("The reply ended before the step did.") }

      return sample
    }
  }
#endif
