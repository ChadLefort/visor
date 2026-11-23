import SwiftUI
import VisorKit

/// Where Sentinel's pupil looks, a whole mark pixel at a time, as the web's `sentinel-eye` moves it:
/// along typed text, and around while it listens and talks.
@Observable
final class SentinelEye {
  private(set) var look: CGPoint = .zero
  @ObservationIgnored private var target: CGPoint = .zero
  @ObservationIgnored private var walker: Task<Void, Never>?
  /// Waits for the owner's typing to pause, then looks back up.
  @ObservationIgnored private var resting: Task<Void, Never>?

  /// How far the pupil looks, in mark pixels, keeping it inside the lens.
  static let reach: CGFloat = 3
  /// How far it looks reading, down and either side, a pixel short of the scan's reach on the web.
  private static var readReach: CGFloat { CGFloat(TypingPace.reach) }
  private static let step = Duration.milliseconds(50)

  var still: Bool { UIAccessibility.isReduceMotionEnabled }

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

  /// Reads `letters` letters as they type out, one each `TypingPace.letter`: down at the line, left to right, then back up.
  func readAlong(_ letters: Int) async {
    guard !still, letters > 0 else { return }

    for letter in 0..<letters {
      look(CGFloat(TypingPace.column(across: Double(letter) / Double(max(1, letters - 1)))), Self.readReach)
      try? await Task.sleep(for: TypingPace.letter)

      // The owner's typing takes the eye from the greeting.
      if Task.isCancelled || resting != nil { return }
    }

    try? await Task.sleep(for: TypingPace.idle)

    if resting == nil { look(0, 0) }
  }

  /// Looks down at the owner's caret `across` the line they type, from 0 at its start to 1 at its end,
  /// and back up once they pause, as the web's `watchTyping` does.
  func follow(_ across: Double) {
    look(CGFloat(TypingPace.column(across: across)), Self.readReach)
    resting?.cancel()
    resting = Task { @MainActor [weak self] in
      do {
        try await Task.sleep(for: TypingPace.idle)
      } catch {
        return
      }

      self?.resting = nil
      self?.look(0, 0)
    }
  }

  /// Glances around while listening or talking, and scans side to side while thinking, until cancelled.
  func wander(scanning: Bool) async {
    if scanning {
      await Self.scan { look($0, 0) }
    } else {
      while !Task.isCancelled {
        look(CGFloat(Int.random(in: -3...3)), CGFloat(Int.random(in: -2...2)))
        try? await Task.sleep(for: .milliseconds(Int.random(in: 500...1300)))
      }
    }

    look(0, 0)
  }

  /// Looks to one side and the other, a push each way, until cancelled: Sentinel thinking, in the app
  /// and on the island.
  static func scan(_ look: (CGFloat) -> Void) async {
    var side: CGFloat = -1

    while !Task.isCancelled {
      look(side * reach)
      side = -side
      try? await Task.sleep(for: .milliseconds(700))
    }
  }
}
