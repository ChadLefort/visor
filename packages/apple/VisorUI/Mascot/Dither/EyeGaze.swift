import CoreGraphics
import Foundation

nonisolated struct EyeGaze {
  private static let ease = 0.14
  private static let patience = 3.0
  private static let glance = 1.9
  private static let blinkEvery = 4.7
  private static let blink = 0.26

  private(set) var look = EyeLook()
  private var target = CGPoint.zero
  private var pointer: CGPoint?
  private var moved = -TimeInterval.infinity
  private var reading = false

  mutating func step(at time: TimeInterval, pointer next: CGPoint, typed: CGPoint?) {
    if let typed {
      target = typed
      moved = time
    } else if reading {
      target = .zero
    } else if let pointer, pointer != next {
      let far = max(120, hypot(next.x, next.y))

      target = CGPoint(x: next.x / far, y: next.y / far)
      moved = time
    } else if time - moved > Self.patience {
      target = Self.wander(at: time)
    }

    reading = typed != nil
    pointer = next

    let blinking = time.truncatingRemainder(dividingBy: Self.blinkEvery)

    look.x += (target.x - look.x) * Self.ease
    look.y += (target.y - look.y) * Self.ease
    look.lid = blinking < Self.blink ? sin(blinking / Self.blink * .pi) : 0
    look.time = time
  }

  private static func wander(at time: TimeInterval) -> CGPoint {
    let turn = (time / glance).rounded(.down)
    let angle = Dither.noise(turn * 7.3, 3.1) * 2 * .pi
    let far = Dither.noise(turn * 2.9, 8.7) > 0.3 ? 0.95 : 0

    return CGPoint(x: cos(angle) * far, y: sin(angle) * far * 0.7)
  }
}
