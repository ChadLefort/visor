import Foundation

public enum VimReach: Equatable, Sendable {
  case points(Double)
  case screens(Double)
  case start
  case end
}

extension VimMotion {
  private static let line = 48.0

  public func reach(_ count: Int = 1) -> VimReach? {
    let steps = Double(count)

    return switch self {
    case .down: .points(Self.line * steps)
    case .up: .points(-Self.line * steps)
    case .halfDown: .screens(0.5 * steps)
    case .halfUp: .screens(-0.5 * steps)
    case .pageDown: .screens(0.9 * steps)
    case .pageUp: .screens(-0.9 * steps)
    case .first: .start
    case .last: .end
    case .left, .right, .center: nil
    }
  }

  /// How far a second of holding the key scrolls when it repeats every `interval` seconds.
  public func reachPerSecond(every interval: Double) -> VimReach? {
    guard [.down, .up, .halfDown, .halfUp].contains(self) else { return nil }

    return switch reach() {
    case .points(let points): .points(points / interval)
    case .screens(let screens): .screens(screens / interval)
    default: nil
    }
  }
}
