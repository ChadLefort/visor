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

  // oxlint-disable-next-line visor/comments -- Observation tells of a change before the value is stored, and the display link can't call while a page is built
  /// When each click's trip left: `SidebarGoing` ends a trip once the frame that lit its row has gone to the screen,
  /// and a quicker click takes the trip over, so a click was lit by the time what's lit next changes.
  private final class BenchTrips {
    private let lit: [() -> Bool]
    private(set) var left: [CFTimeInterval?]

    init(_ clicks: [BenchClick]) {
      lit = clicks.map(\.lit)
      left = clicks.map { _ in nil }
      watch()
    }

    private func watch() {
      withObservationTracking {
        _ = SidebarGoing.shared.place
        _ = SidebarGoing.shared.page
      } onChange: { [weak self] in
        MainActor.assumeIsolated { self?.leaving() }
      }
    }

    private func leaving() {
      let now = CACurrentMediaTime()

      for index in lit.indices where left[index] == nil && lit[index]() { left[index] = now }

      watch()
    }
  }

  extension BenchScript {
    private static let quiet = 0.4
    private static let longestSettle = 5.0

    // oxlint-disable-next-line visor/comments -- the render server draws a fade without the main thread
    /// Clicks, `every` so many seconds, and times each click to its highlight, and the last to its content and, if it
    /// `settles`, to the end of the work it caused. A click is lit when its trip left, or when a frame saw it lit if
    /// that came first or it made no trip. Content is `shown` with every request the clicks made answered.
    /// Settled is when the main thread last ran longer than half a frame, or a request ended, before
    /// `quiet` seconds of neither; fades the render server draws aren't counted.
    func click(
      _ what: String, _ clicks: [BenchClick], every: Double = 0, settles: Bool = true, shown: @escaping () -> Bool
    ) async throws -> BenchSample {
      let requested = RequestTally.made
      let meter = BenchMeter()
      var started = CACurrentMediaTime()
      var lit = clicks.map { _ in BenchMark() }
      var content = BenchMark()
      var trips: BenchTrips?
      var (requests, answered) = (requested, started)
      var quietBefore = false

      let begin = {
        started = CACurrentMediaTime()
        answered = started
        trips = BenchTrips(clicks)
        self.pointer.click(clicks.map(\.point), every: every)
      }
      let recorded = await frames.record(act: begin) { _ in
        let now = CACurrentMediaTime()
        let loading = !RequestTally.open(after: requested).isEmpty

        if loading || RequestTally.made != requests { (requests, answered) = (RequestTally.made, now) }

        for index in clicks.indices { lit[index].note(clicks[index].lit(), at: now) }

        content.note(lit.allSatisfy { $0.at != nil } && !loading && shown(), at: now)

        guard let arrived = content.at else { return now - started < 15 }

        guard settles else { return now - arrived < Self.quiet }

        // oxlint-disable-next-line visor/comments -- a display link can call before the run loop ends a long stretch
        // A stretch still running isn't in `lastBusy` yet, so quiet counts once the next frame finds it too.
        let quiet = now - max(meter.lastBusy, answered, arrived) >= Self.quiet

        defer { quietBefore = quiet }

        return !(quiet && quietBefore) && now - arrived < Self.longestSettle
      }

      var sample = meter.stop(frames: recorded)

      guard let arrived = content.at else {
        let missed = lit.filter { $0.at == nil }.count

        let open = RequestTally.open(after: requested).joined(separator: ", ")

        throw BenchFailure(
          missed > 0
            ? "\(what): \(missed) clicks weren't taken."
            : "\(what) didn't show\(open.isEmpty ? "" : ", waiting for \(open)").")
      }

      let lastClick = started + every * Double(clicks.count - 1)

      sample.walls = [(arrived - lastClick) * 1000]
      sample.phases["content"] = sample.walls
      sample.phases["highlight"] = lit.enumerated().compactMap { index, mark in
        let clicked = started + every * Double(index)

        return [trips?.left[index], mark.at].compactMap(\.self).min().map { ($0 - clicked) * 1000 }
      }

      if settles {
        let end = max(meter.lastBusy, answered, arrived)

        guard CACurrentMediaTime() - end >= Self.quiet else {
          let open = RequestTally.open(after: requested)
          let last =
            open.isEmpty ? "a main-thread stretch of \(Int(meter.lastStretch)) ms" : open.joined(separator: ", ")

          throw BenchFailure("\(what) was still working after \(Int(Self.longestSettle)) s, last on \(last).")
        }

        sample.phases["settled"] = [(end - lastClick) * 1000]
      }

      return sample
    }
  }
#endif
