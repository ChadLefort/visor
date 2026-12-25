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
        BenchStep("jump to a far message", prepare: opening(script, long)) { try await script.jumpFar() },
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

    func jumpFar() async throws -> BenchSample {
      guard let document = BenchWindow.transcript(in: window)?.documentView as? TranscriptDocument else {
        throw BenchFailure("No transcript to jump in.")
      }

      _ = document.read(.last, count: 1)
      try await rest(1)

      let ticks = { [window] in
        BenchWindow.outline(in: window)?.accessibilityChildren()?.compactMap { $0 as? NSAccessibilityElement } ?? []
      }

      guard let far = ticks().first, let asked = far.accessibilityLabel(), !far.isAccessibilitySelected() else {
        throw BenchFailure("The outline has no far message to jump to.")
      }

      let sample = await frames.sample(act: { _ = far.accessibilityPerformPress() }, while: { $0 < 1.5 })
      let landed = ticks().first { $0.isAccessibilitySelected() }?.accessibilityLabel()

      guard landed == asked else {
        throw BenchFailure("Asked for \(asked), the outline is on \(landed ?? "nothing").")
      }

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
