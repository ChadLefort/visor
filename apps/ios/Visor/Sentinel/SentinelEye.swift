import SwiftUI

/// Where Sentinel's pupil looks, a whole mark pixel at a time, as the web's `sentinel-eye` moves it:
/// along typed text, after the owner's typing, and around while it listens and talks.
@Observable
final class SentinelEye {
  private(set) var look: CGPoint = .zero
  @ObservationIgnored private var target: CGPoint = .zero
  @ObservationIgnored private var walker: Task<Void, Never>?
  @ObservationIgnored private var idle: Task<Void, Never>?

  /// How far the pupil looks, in mark pixels, keeping it inside the lens.
  static let reach: CGFloat = 3
  private static let step = Duration.milliseconds(50)
  private static let idleAfter = Duration.seconds(1)

  var still: Bool { UIAccessibility.isReduceMotionEnabled }

  // A whole pixel toward the target, or none once there.
  private static func unit(_ gap: CGFloat) -> CGFloat { gap > 0 ? 1 : gap < 0 ? -1 : 0 }

  func look(_ x: CGFloat, _ y: CGFloat) {
    target = CGPoint(x: x.rounded(), y: y.rounded())

    if still {
      look = target

      return
    }

    guard walker == nil else { return }

    walker = Task { @MainActor [weak self] in
      while let self, self.look != self.target, !Task.isCancelled {
        self.look = CGPoint(
          x: self.look.x + Self.unit(self.target.x - self.look.x),
          y: self.look.y + Self.unit(self.target.y - self.look.y))
        try? await Task.sleep(for: Self.step)
      }

      self?.walker = nil
    }
  }

  /// Reads `letters` letters as they type out, 110 ms each: down at the line, left to right, then back up.
  func readAlong(_ letters: Int) async {
    guard !still, letters > 0 else { return }

    for letter in 0..<letters {
      look(-Self.reach + 2 * Self.reach * CGFloat(letter) / CGFloat(max(1, letters - 1)), Self.reach)
      try? await Task.sleep(for: .milliseconds(110))

      if Task.isCancelled { return }
    }

    try? await Task.sleep(for: Self.idleAfter)
    look(0, 0)
  }

  /// Follows the owner's typing to the end of the line they're on, then looks back up after a second.
  func follow(_ text: String, across perLine: Int = 34) {
    let line = text.split(separator: "\n", omittingEmptySubsequences: false).last ?? ""
    let along = CGFloat(line.count % perLine) / CGFloat(perLine)

    look(-Self.reach + 2 * Self.reach * along, Self.reach)
    idle?.cancel()
    idle = Task { @MainActor [weak self] in
      try? await Task.sleep(for: Self.idleAfter)

      if !Task.isCancelled { self?.look(0, 0) }
    }
  }

  /// Glances around while listening or talking, and scans side to side while thinking, until cancelled.
  func wander(scanning: Bool) async {
    var side: CGFloat = 1

    while !Task.isCancelled {
      if scanning {
        look(side * Self.reach, 0)
        side = -side
        try? await Task.sleep(for: .milliseconds(700))
      } else {
        look(CGFloat(Int.random(in: -3...3)), CGFloat(Int.random(in: -2...2)))
        try? await Task.sleep(for: .milliseconds(Int.random(in: 500...1300)))
      }
    }

    look(0, 0)
  }
}
