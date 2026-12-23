#if DEBUG
  import AppKit
  import VisorKit

  struct BenchClick {
    let point: CGPoint
    let lit: () -> Bool
  }

  // oxlint-disable-next-line visor/comments -- a display link can call before SwiftUI lays a change out
  /// When what a click changed was on screen: the frame after the one that first saw it, since the first can come
  /// before the change is laid out.
  private struct BenchMark {
    private var seen = false
    private(set) var at: CFTimeInterval?

    mutating func note(_ met: Bool, at now: CFTimeInterval) {
      guard at == nil else { return }

      if seen { at = now }

      seen = met
    }
  }

  extension BenchScript {
    private static let quiet = 0.4
    private static let longestSettle = 5.0

    // oxlint-disable-next-line visor/comments -- the render server draws a fade without the main thread
    /// Clicks, `every` so many seconds, and times each click to its highlight, and the last to its content and, if it
    /// `settles`, to the end of the work it caused. Content is `shown` with every request the clicks made answered.
    /// Settled is when the main thread last ran longer than half a frame, or a request ended, before
    /// `quiet` seconds of neither; fades the render server draws aren't counted.
    func click(
      _ what: String, _ clicks: [BenchClick], every: Double = 0, settles: Bool = true, shown: @escaping () -> Bool
    ) async throws -> BenchSample {
      let requested = RequestTally.made
      let presses = BenchPresses(self)

      defer { presses.stop() }

      let meter = BenchMeter()
      var started = CACurrentMediaTime()
      var lit = clicks.map { _ in BenchMark() }
      var content = BenchMark()
      var (requests, answered) = (requested, started)

      let begin = {
        started = CACurrentMediaTime()
        answered = started
        self.pointer.click(clicks.map(\.point), every: every)
      }
      let recorded = await frames.record(act: begin) { _ in
        let now = CACurrentMediaTime()
        let loading = !RequestTally.open(after: requested).isEmpty

        presses.watch()

        if loading || RequestTally.made != requests { (requests, answered) = (RequestTally.made, now) }

        for index in clicks.indices { lit[index].note(clicks[index].lit(), at: now) }

        if content.at == nil { content.note(lit.allSatisfy { $0.at != nil } && !loading && shown(), at: now) }

        guard let arrived = content.at else { return now - started < 15 }

        guard settles else { return now - arrived < Self.quiet }

        return now - max(meter.lastBusy, answered, arrived) < Self.quiet && now - arrived < Self.longestSettle
      }

      var sample = meter.stop(frames: recorded)

      guard let arrived = content.at else {
        let missed = lit.filter { $0.at == nil }.count

        throw BenchFailure(
          missed > 0 ? "\(what): \(missed) clicks weren't taken. \(presses.account)" : "\(what) didn't show.")
      }

      guard shown() else { throw BenchFailure("\(what) showed and then went blank.") }

      let lastClick = started + every * Double(clicks.count - 1)

      sample.walls = [(arrived - lastClick) * 1000]
      sample.phases["content"] = sample.walls
      sample.phases["highlight"] = lit.enumerated().compactMap { index, mark in
        let clicked = started + every * Double(index)

        return mark.at.map { ($0 - clicked) * 1000 }
      }

      if settles {
        let end = max(meter.lastBusy, answered, arrived)

        guard CACurrentMediaTime() - end >= Self.quiet else {
          throw BenchFailure("\(what) was still working after \(Int(Self.longestSettle)) s.")
        }

        sample.phases["settled"] = [(end - lastClick) * 1000]
      }

      return sample
    }
  }
#endif
