#if DEBUG
  import AppKit
  import VisorKit

  extension BenchSuites {
    static func paneMoves(_ script: BenchScript) -> [BenchStep] {
      let panes = { (count: Int) in { try await script.arrange(tabs: 1, panes: count) } }

      let floated = {
        try await panes(2)()
        _ = try await script.floatPane()
      }

      return [
        BenchStep("split pane", .settling(), prepare: panes(2)) { try await script.splitPane() },
        BenchStep("close pane", .settling(), prepare: panes(3)) { try await script.closePane() },
        BenchStep("float pane", .settling(), prepare: panes(2)) { try await script.floatPane() },
        BenchStep("dock pane", .settling(), prepare: floated) { try await script.dockPane() },
        BenchStep("drag sidebar chat into pane", prepare: panes(2)) { try await script.dropChat() },
        BenchStep("drag file into pane", prepare: panes(1)) { try await script.dropFile() },
      ]
    }
  }

  private enum PaneButton: Int {
    case close, float, maximize, splitDown, splitRight
  }

  extension BenchScript {
    private var store: PaneStore { .shared }

    func splitPane() async throws -> BenchSample {
      let count = store.shown.panes.count

      let sample = try await click(
        "A split", [BenchClick(point: try button(.splitRight)) { self.store.shown.panes.count > count }],
        shown: { true })

      try await grabDividers()

      return sample
    }

    func closePane() async throws -> BenchSample {
      let closing = store.shown.focused

      let sample = try await click(
        "Closing a pane", [BenchClick(point: try button(.close)) { !self.store.shown.panes.contains(closing) }],
        shown: { true })

      try await grabDividers()

      return sample
    }

    func floatPane() async throws -> BenchSample {
      let pane = store.shown.focused

      return try await click(
        "A floating pane", [BenchClick(point: try button(.float)) { self.store.floats(pane) }],
        shown: { PaneWindows.shared.floatingWindow(for: pane)?.isVisible == true })
    }

    func dockPane() async throws -> BenchSample {
      guard let pane = store.floating.last?.pane else { throw BenchFailure("No pane floats.") }

      return try await frames.timed(
        "The pane didn't dock.", until: { self.store.shown.panes.contains(pane) },
        act: { PaneWindows.shared.dock(pane) })
    }

    func dropChat() async throws -> BenchSample {
      try await seeFinishedChats()

      guard let chat = listedChats.first else { throw BenchFailure("The sidebar lists no chats.") }

      return try await drop(
        PaneDragItem(title: chat.title, pages: app.routes(toConversation: chat.id, from: .work)),
        shown: arrivingTranscript())
    }

    func dropFile() async throws -> BenchSample {
      let files = try await codeFiles()
      let session = CodeSession.focused

      guard let pages = session.pages(at: files[0]) else { throw BenchFailure("Code has no page for \(files[0]).") }

      return try await drop(PaneDragItem(title: files[0], pages: pages)) {
        CodeSession.of(self.store.shown.focused).editor.active == files[0]
      }
    }

    // oxlint-disable-next-line visor/comments -- only the window server starts an AppKit dragging session, from a press on a real mouse
    /// Carries `item` over the panes and drops it at the window's trailing edge, through the calls the drop surface
    /// makes for each move of a real drag. An app can't start a dragging session itself.
    private func drop(_ item: PaneDragItem, shown: @escaping () -> Bool) async throws -> BenchSample {
      let (drag, bounds, count) = (PaneDrag.shared, store.bounds, store.shown.panes.count)
      let path = [CGPoint(x: bounds.minX + 20, y: bounds.midY), CGPoint(x: bounds.maxX - 40, y: bounds.midY)]

      drag.lift(item)

      let carried = await frames.sample { elapsed in
        drag.hover(item, at: Self.along(path, min(elapsed, 1)))

        return elapsed < 1
      }
      let dropped = try await frames.timed(
        "\(item.title) didn't open in a pane.", settle: 0.6,
        until: { self.store.shown.panes.count > count && shown() },
        act: {
          drag.release()
          drag.lift(nil)
        })

      return carried + dropped
    }

    private func button(_ button: PaneButton) throws -> CGPoint {
      let side = PaneHeaderButton.side
      let frame = try frame(of: store.shown.focused)

      return CGPoint(
        x: frame.maxX - 8 - side / 2 - (side + 2) * Double(button.rawValue), y: frame.maxY - PaneHeader.height / 2)
    }

    func header(of pane: PaneID) throws -> CGPoint {
      let frame = try frame(of: pane)

      return CGPoint(x: frame.minX + frame.width / 3, y: frame.maxY - PaneHeader.height / 2)
    }

    private func frame(of pane: PaneID) throws -> CGRect {
      guard let frame = store.canvas?.screenFrame(of: pane) else { throw BenchFailure("The window shows no pane.") }

      return window.convertFromScreen(frame)
    }
  }
#endif
