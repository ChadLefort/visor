#if DEBUG
  import AppKit
  import VisorKit

  /// The bench's `new-chat-look` script: a new chat alone, beside a pane, in a narrow pane and in a low one, each empty
  /// and with a line typed, which only a focused message box takes.
  extension BenchScript {
    func newChatLook() async throws -> [String: Any] {
      let store = PaneStore.shared
      var shown: [[String: Any]] = []

      try await show([])
      shown.append(try await newChat("alone", in: store.shown.focused))

      for (name, side, points) in [("beside", PaneSide.right, 0.0), ("narrow", .right, 370), ("low", .down, 300)] {
        let first = store.shown.focused
        let whole = side == .right ? store.bounds.width : store.bounds.height

        guard let pane = store.open(side, beside: first, share: points == 0 ? 0.5 : points / whole) else {
          throw BenchFailure("Visor didn't open the \(name) pane.")
        }

        shown.append(try await newChat(name, in: pane))
        store.close(pane, endingProgram: true)
        try await rest(1)
      }

      return ["shown": shown, "failed": shown.filter { $0["focused"] as? Bool != true }.count]
    }

    private func newChat(_ name: String, in pane: PaneID) async throws -> [String: Any] {
      PaneStore.shared.models[pane]?.showNewChat()
      try await rest(2.5)
      await picture("newchat-\(name)-empty")

      let frame = PaneStore.shared.shown.frames(in: PaneStore.shared.bounds).panes[pane] ?? .zero
      var entry: [String: Any] = ["name": name, "width": frame.width, "height": frame.height]

      guard let field = window.firstResponder as? LiveMarkdownNSTextView else {
        entry["focused"] = false
        entry["keys"] = "\(Swift.type(of: window.firstResponder))"

        return entry
      }

      let place = field.convert(field.bounds, to: PaneStore.shared.canvas)

      entry["focused"] = frame.intersects(place)
      entry["caret"] = field.selectedRange().location
      field.insertText("Where do the lasers point?", replacementRange: NSRange(location: NSNotFound, length: 0))
      try await rest(1)
      await picture("newchat-\(name)-typed")
      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      try await rest(0.3)

      return entry
    }
  }
#endif
