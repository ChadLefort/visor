#if DEBUG
  import AppKit
  import VisorKit

  final class BenchScript {
    private let app = AppModel.shared
    private let window: NSWindow
    private let frames: BenchFrames
    private static let scrollSpeed: Double = 2400

    init(window: NSWindow, frames: BenchFrames) {
      self.window = window
      self.frames = frames
    }

    func rest(_ seconds: Double) async throws {
      try await Task.sleep(for: .seconds(seconds))
    }

    func show(_ routes: [Route]) async throws {
      app.show(routes)
      try await frames.until("The conversation stayed on screen.") { [window] in
        BenchWindow.transcript(in: window) == nil
      }
    }

    @discardableResult
    func open(_ title: String) async throws -> String {
      guard let key = app.dashboard?.conversations.first(where: { $0.summary == title })?.key else {
        throw BenchFailure("The demo has no chat named \(title).")
      }

      try await show([])
      app.showConversation(key)

      var height: CGFloat = 0
      var still = 0.0

      try await frames.until("\(title) didn't show its latest turn.") { [window, frames] in
        guard let list = BenchWindow.transcript(in: window), let document = list.documentView else { return false }

        let tall = document.frame.height > list.contentView.bounds.height

        still = tall && document.frame.height == height ? still + frames.refresh : 0
        height = document.frame.height

        return still >= 0.5
      }

      return key
    }

    @discardableResult
    func scroll(for seconds: Double, back: Bool) async throws -> [Double] {
      guard let list = BenchWindow.transcript(in: window), let document = list.documentView else {
        throw BenchFailure("No transcript to scroll.")
      }

      let clip = list.contentView
      var before = 0.0

      return await frames.record { elapsed in
        let step = (elapsed - before) * Self.scrollSpeed
        let lowest = max(0, document.frame.height - clip.bounds.height)

        before = elapsed
        clip.setBoundsOrigin(
          CGPoint(x: 0, y: min(max(clip.bounds.minY + (elapsed <= seconds ? -step : step), 0), lowest)))
        list.reflectScrolledClipView(clip)

        return elapsed < (back ? seconds * 2 : seconds)
      }
    }

    func dragDrawer() async throws -> [Double] {
      let drawer = DrawerWidths.shared.details
      let start = DrawerWidths.shared.detailsTaken

      guard start > 0 else { throw BenchFailure("The details drawer wasn't open.") }

      let stops = [
        (0.0, start), (0.5, drawer.limits.min), (2, drawer.limits.max), (3.5, drawer.limits.min), (4, start),
      ]

      let durations = await frames.record { elapsed in
        let next = stops.firstIndex { $0.0 >= elapsed } ?? stops.count - 1
        let (from, to) = (stops[max(next - 1, 0)], stops[next])
        let along = to.0 > from.0 ? min(max((elapsed - from.0) / (to.0 - from.0), 0), 1) : 1

        drawer.benchDrag(from: start, by: from.1 + (to.1 - from.1) * along - start)

        return elapsed < 4
      }

      drawer.benchEndDrag()

      return durations
    }

    func stream(into key: String) async throws -> [Double] {
      guard let client = app.client else { throw BenchFailure("Not connected to the demo.") }

      try await client.sendMessage("Explain it at length.", to: key)

      var began = false
      var ended = false

      let durations = await frames.record { [app] elapsed in
        let running = app.conversation(key)?.status == .running

        began = began || running
        ended = began && !running

        return !ended && elapsed < (began ? 90 : 15)
      }

      guard ended else { throw BenchFailure(began ? "The reply didn't finish." : "The reply didn't start.") }

      return durations
    }

    func type(into key: String) async throws -> [Double] {
      try await frames.until("The message box didn't take the keys.") { [window] in
        window.firstResponder is NSTextView
      }

      guard let field = window.firstResponder as? NSTextView else {
        throw BenchFailure("The message box didn't take the keys.")
      }

      var left = Self.typed[...]

      let durations = await frames.record { _ in
        field.insertText(String(left.removeFirst()), replacementRange: field.selectedRange())

        return !left.isEmpty
      }

      let draft = { DraftStore.shared.draft(for: DraftStore.chatKey(key, instance: nil)) }

      await frames.next()

      guard draft() == Self.typed else { throw BenchFailure("The draft kept \(draft().count) characters.") }

      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      await frames.next()

      guard draft().isEmpty else { throw BenchFailure("The cleared draft stayed.") }

      return durations
    }

    // oxlint-disable-next-line visor/comments -- macOS autocorrect would change the typed text
    /// 200 characters with no word a Mac corrects and none that opens a menu, as a slash or an at sign would.
    private static let typed = String(
      String(repeating: "The quick brown fox jumps over the lazy dog. ", count: 5).prefix(200))
  }
#endif
