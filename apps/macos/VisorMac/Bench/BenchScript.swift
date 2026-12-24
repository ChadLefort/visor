#if DEBUG
  import AppKit
  import VisorKit

  final class BenchScript {
    let app = AppModel.shared
    let drawers: DrawerWidths
    let window: NSWindow
    let frames: BenchFrames
    static let fast: Double = 2400
    static let slow: Double = 600
    private var shownKey: String?
    var streamed: [String] = []

    init(window: NSWindow, frames: BenchFrames, drawers: DrawerWidths = .shared) {
      self.window = window
      self.frames = frames
      self.drawers = drawers
    }

    func rest(_ seconds: Double) async throws {
      try await Task.sleep(for: .seconds(seconds))
    }

    func show(_ routes: [Route]) async throws {
      shownKey = nil
      app.show(routes)
      try await frames.until("The conversation stayed on screen.") { [window] in
        BenchWindow.transcript(in: window) == nil
      }
    }

    private func key(_ title: String) throws -> String {
      guard let key = app.dashboard?.conversations.first(where: { $0.summary == title })?.key else {
        throw BenchFailure("The demo has no chat named \(title).")
      }

      return key
    }

    @discardableResult
    func open(_ title: String) async throws -> String {
      let key = try key(title)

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

      shownKey = key

      return key
    }

    func opened(_ title: String) async throws -> String {
      let key = try key(title)

      return shownKey == key ? key : try await open(title)
    }

    func openTimed(_ title: String) async throws -> BenchSample {
      let key = try key(title)

      try await show([])
      try await rest(0.5)

      let tall = { [window] in
        guard let list = BenchWindow.transcript(in: window), let document = list.documentView else { return false }

        return document.frame.height > list.contentView.bounds.height
      }
      let sample = try await frames.timed("\(title) didn't open.", until: tall, act: { self.app.showConversation(key) })

      shownKey = key

      return sample
    }

    func openDiff(_ route: Route) async throws -> BenchSample {
      try await show([])
      try await rest(0.5)

      return try await frames.timed(
        "The diff didn't open.",
        until: { [window] in BenchWindow.pageList(in: window).map(BenchWindow.room) ?? 0 > Self.largeDiffRoom },
        act: { self.app.show([route]) })
    }

    func scrollTranscript(for seconds: Double, speed: Double) async throws -> BenchSample {
      guard let list = BenchWindow.transcript(in: window) else { throw BenchFailure("No transcript to scroll.") }

      return await scroll(list, for: seconds, speed: -speed)
    }

    // oxlint-disable-next-line visor/comments -- AppKit posts these live-scroll notifications around a trackpad or wheel scroll
    /// Moves `list` at `speed` points a second, negative toward its top, for `seconds`, then back, a step each frame,
    /// between the notifications AppKit posts around a trackpad's scroll.
    func scroll(_ list: NSScrollView, for seconds: Double, speed: Double) async -> BenchSample {
      await travel(list, for: seconds, speed: speed).sample
    }

    private func travel(
      _ list: NSScrollView, for seconds: Double, speed: Double
    ) async -> (
      sample: BenchSample, farthest: CGFloat
    ) {
      let clip = list.contentView
      let center = NotificationCenter.default
      let start = clip.bounds.minY
      var position = start
      var before = 0.0
      var farthest: CGFloat = 0

      center.post(name: NSScrollView.willStartLiveScrollNotification, object: list)

      let sample = await frames.sample { elapsed in
        let lowest = max(0, BenchWindow.room(list))
        let step = (elapsed - before) * (before < seconds ? speed : -speed)

        before = elapsed
        position = min(max(position + step, 0), lowest)
        clip.setBoundsOrigin(CGPoint(x: clip.bounds.minX, y: position))
        list.reflectScrolledClipView(clip)
        center.post(name: NSScrollView.didLiveScrollNotification, object: list)
        farthest = max(farthest, abs(clip.bounds.minY - start))

        return elapsed < seconds * 2
      }

      center.post(name: NSScrollView.didEndLiveScrollNotification, object: list)

      return (sample, farthest)
    }

    func dragDrawer() async throws -> BenchSample {
      let drawer = drawers.details
      let start = drawers.detailsTaken

      guard start > 0 else { throw BenchFailure("The details drawer wasn't open.") }

      let stops = [
        (0.0, start), (0.5, drawer.limits.min), (2, drawer.limits.max), (3.5, drawer.limits.min), (4, start),
      ]

      let sample = await frames.sample { elapsed in
        let next = stops.firstIndex { $0.0 >= elapsed } ?? stops.count - 1
        let (from, to) = (stops[max(next - 1, 0)], stops[next])
        let along = to.0 > from.0 ? min(max((elapsed - from.0) / (to.0 - from.0), 0), 1) : 1

        drawer.benchDrag(from: start, by: from.1 + (to.1 - from.1) * along - start)

        return elapsed < 4
      }

      drawer.benchEndDrag()

      return sample
    }

    func stream(into key: String, asking: String = "Explain it at length.") async throws -> BenchSample {
      guard let client = app.client else { throw BenchFailure("Not connected to the demo.") }

      try await client.sendMessage(asking, to: key)

      var began = false
      var ended = false

      let sample = await frames.sample { [app] elapsed in
        let running = app.conversation(key)?.status == .running

        began = began || running
        ended = began && !running

        return !ended && elapsed < (began ? 90 : 15)
      }

      guard ended else { throw BenchFailure(began ? "The reply didn't finish." : "The reply didn't start.") }

      return sample
    }

    func type(into key: String) async throws -> BenchSample {
      let field = try composer()
      let sample = try await press(Self.typed)
      let draft = { DraftStore.shared.draft(for: DraftStore.chatKey(key, instance: nil)) }

      await frames.next()

      guard draft() == Self.typed else { throw BenchFailure("The draft kept \(draft().count) characters.") }

      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      await frames.next()

      guard draft().isEmpty else { throw BenchFailure("The cleared draft stayed.") }

      return sample
    }

    func typeWhileACommandPrints(in key: String) async throws -> BenchSample {
      try await restartStream(key, asking: "Run the noisy tests.")
      try await rest(2)

      let sample = try await type(into: key)

      guard streaming(key) else { throw BenchFailure("The command ended before the typing did.") }

      try await app.client?.stop(key)

      return sample
    }

    /// The message box of the chat the step uses, the largest transcript's, focused.
    func composer() throws -> NSTextView {
      guard let list = BenchWindow.transcripts(in: window).max(by: { $0.frame.height < $1.frame.height }),
        let box = BenchWindow.editor(below: list, in: window), window.makeFirstResponder(box),
        let field = window.firstResponder as? NSTextView
      else { throw BenchFailure("No message box took the keys: \(BenchWindow.describeEditors(in: window)).") }

      return field
    }

    func settledList(_ find: @escaping () -> NSScrollView?) async throws -> NSScrollView {
      var room: CGFloat = -1
      var still = 0.0

      do {
        try await frames.until("") { [frames] in
          let now = find().map(BenchWindow.room) ?? -1

          still = now >= Self.minListTravel && now == room ? still + frames.refresh : 0
          room = now

          return still >= 0.5
        }
      } catch {
        throw BenchFailure("The lists didn't settle: \(BenchWindow.describeLists(in: window)).")
      }

      guard let list = find() else {
        throw BenchFailure("Nothing scrolls there: \(BenchWindow.describeLists(in: window)).")
      }

      return list
    }

    func scrollList() async throws -> BenchSample {
      let list = try await settledList { [window] in BenchWindow.pageList(in: window) }
      let lowest = BenchWindow.room(list)
      let down = list.contentView.bounds.minY < lowest - 1
      let needed = min(lowest, Self.fast * Self.listSeconds)
      let seconds = Double(needed) / Self.fast
      let tolerance = max(1, Self.fast * frames.refresh)

      guard needed >= Self.minListTravel else {
        throw BenchFailure(
          "\(BenchWindow.describe(list)) has only \(Int(lowest)) pt to scroll, short of \(Int(Self.minListTravel)).")
      }

      let (sample, farthest) = await travel(list, for: seconds, speed: down ? Self.fast : -Self.fast)

      guard farthest >= needed - tolerance else {
        throw BenchFailure("\(BenchWindow.describe(list)) scrolled \(Int(farthest)) pt, short of \(Int(needed)).")
      }

      return sample
    }

    // oxlint-disable-next-line visor/comments -- AppKit posts these around a resize the pointer drags
    /// Narrows the window by up to 360 points and widens it back over two seconds, between the notifications AppKit
    /// posts around a drag of the window's edge.
    func resize() async -> BenchSample {
      let start = window.frame
      let center = NotificationCenter.default

      center.post(name: NSWindow.willStartLiveResizeNotification, object: window)

      let sample = await frames.sample { [window] elapsed in
        let part = min(elapsed / 2, 1)
        let width = (start.width - 360 * sin(part * .pi)).rounded()

        window.setFrame(NSRect(x: start.minX, y: start.minY, width: width, height: start.height), display: true)

        return part < 1
      }

      window.setFrame(start, display: true)
      center.post(name: NSWindow.didEndLiveResizeNotification, object: window)

      return sample
    }

    private static let listSeconds = 1.0
    private static let largeDiffRoom: CGFloat = 20_000
    private static let minListTravel: CGFloat = 500

    // oxlint-disable-next-line visor/comments -- macOS autocorrect would change the typed text
    /// 200 lowercase characters, which `press` has keys for, with no word a Mac corrects.
    static let typed = String(String(repeating: "the quick brown fox jumps over the lazy dog ", count: 5).prefix(200))
  }
#endif
