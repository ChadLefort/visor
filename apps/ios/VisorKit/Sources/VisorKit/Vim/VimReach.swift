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

  public var reachPerSecond: VimReach? {
    switch self {
    case .down: .points(Self.line * 18)
    case .up: .points(-Self.line * 18)
    case .halfDown: .screens(1.5)
    case .halfUp: .screens(-1.5)
    default: nil
    }
  }
}
