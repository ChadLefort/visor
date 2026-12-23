import CoreGraphics
import Foundation

public struct EyeLook: Equatable, Sendable {
  public internal(set) var x = 0.0
  public internal(set) var y = 0.0
  public internal(set) var lid = 0.0

  public init() {}
}

public struct EyeGaze: Sendable {
  private static let ease = 0.14
  private static let settled = 0.02
  private static let places = 12.0
  private static let patience = 3.0
  private static let glance = 1.9
  private static let blinkEvery = 4.7
  private static let blink = 0.26

  public private(set) var look = EyeLook()
  private var eased = CGPoint.zero
  private var target = CGPoint.zero
  private var pointer: CGPoint?
  private var started = false
  private var moved = -TimeInterval.infinity
  private var reading = false

  public init() {}

  public mutating func step(at time: TimeInterval, pointer next: CGPoint?, typed: CGPoint?) {
    if let typed {
      target = typed
      moved = time
    } else if reading {
      target = .zero
    } else if started, pointer != next {
      target = next.map(Self.toward) ?? .zero
      moved = time
    } else if time - moved >= Self.patience {
      target = Self.wander(at: time)
    }

    reading = typed != nil
    pointer = next
    started = true
    eased.x += (target.x - eased.x) * Self.ease
    eased.y += (target.y - eased.y) * Self.ease

    if hypot(target.x - eased.x, target.y - eased.y) < Self.settled { eased = target }

    look.x = (eased.x * Self.places).rounded() / Self.places
    look.y = (eased.y * Self.places).rounded() / Self.places
    look.lid = Self.lid(at: time)
  }

  public mutating func openLid() { look.lid = 0 }

  public func nextMove(after time: TimeInterval) -> TimeInterval? {
    guard eased == target, time.truncatingRemainder(dividingBy: Self.blinkEvery) >= Self.blink else { return nil }

    let blink = Self.next(Self.blinkEvery, after: time)

    let ready = moved + Self.patience

    return reading ? blink : min(blink, ready > time ? ready : Self.next(Self.glance, after: time))
  }

  private static func next(_ period: TimeInterval, after time: TimeInterval) -> TimeInterval {
    time - time.truncatingRemainder(dividingBy: period) + period
  }

  private static func toward(_ point: CGPoint) -> CGPoint {
    let far = max(120, hypot(point.x, point.y))

    return CGPoint(x: point.x / far, y: point.y / far)
  }

  private static func lid(at time: TimeInterval) -> Double {
    let blinking = time.truncatingRemainder(dividingBy: blinkEvery)

    return blinking < blink ? sin(blinking / blink * .pi) : 0
  }

  private static func wander(at time: TimeInterval) -> CGPoint {
    let turn = ((time - time.truncatingRemainder(dividingBy: glance)) / glance).rounded()
    let angle = DitherNoise.at(turn * 7.3, 3.1) * 2 * .pi
    let far = DitherNoise.at(turn * 2.9, 8.7) > 0.3 ? 0.95 : 0

    return CGPoint(x: cos(angle) * far, y: sin(angle) * far * 0.7)
  }
}
