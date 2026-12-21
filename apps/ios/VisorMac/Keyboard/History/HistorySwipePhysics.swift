import CoreGraphics
import Foundation

enum HistoryDirection: Equatable {
  case back
  case forward

  var sign: CGFloat { self == .back ? 1 : -1 }
}

enum HistorySwipeLean: Equatable {
  case undecided
  case across
  case down
}

struct HistorySheetMetrics: Equatable {
  let topX: CGFloat
  let underX: CGFloat
  let underClipWidth: CGFloat
  let dimOpacity: Float
  let shadowOpacity: Float
  let edgeOpacity: Float
  let open: CGFloat
}

enum HistorySwipePhysics {
  static let parallaxShare: CGFloat = 0.24
  static let maxParallax: CGFloat = 340
  static let maxDimOpacity: Float = 0.26
  static let shadowWidth: CGFloat = 36
  static let maxEdgeOpacity: Float = 0.09
  static let hysteresis: CGFloat = 16
  static let flickVelocity: CGFloat = 500
  static let cancelVelocity: CGFloat = 320
  static let minFlickTravel: CGFloat = 20
  static let projectionSeconds: CGFloat = 0.14
  static let minProjectionTravel: CGFloat = 16
  static let minProjectionVelocity: CGFloat = 150
  static let interactiveResponse: Double = 0.19
  static let triggeredResponse: Double = 0.16

  // oxlint-disable-next-line visor/comments -- a trackpad's first points often lean vertical before a sideways swipe settles
  /// A gesture is read once it clearly leans one way, so a sideways swipe whose first points drift down still
  /// swipes, and a scroll that wobbles sideways still scrolls.
  static func lean(x: CGFloat, y: CGFloat) -> HistorySwipeLean {
    let across = abs(x)
    let down = abs(y)

    if across >= 5, across > down { return .across }

    if down >= 10, down > across * 2 { return .down }

    return across + down >= 30 ? .down : .undecided
  }

  static func commitDistance(for width: CGFloat) -> CGFloat {
    min(max(width * 0.28, 96), 220)
  }

  static func rubberBand(_ delta: CGFloat, limit: CGFloat, maxTravel: CGFloat = 68) -> CGFloat {
    let distance = abs(delta)

    guard distance > 0, limit > 0 else { return 0 }

    let effective = min(maxTravel, limit * 0.14)
    let resistance: CGFloat = 0.42
    let scaled = (distance * resistance * effective) / (effective + resistance * distance)

    return delta >= 0 ? scaled : -scaled
  }

  static func topPosition(
    rawTranslation: CGFloat, direction: HistoryDirection, width: CGFloat, hasDestination: Bool
  ) -> CGFloat {
    guard width > 0 else { return 0 }

    guard hasDestination else {
      return rubberBand(rawTranslation, limit: width)
    }

    switch direction {
    case .back:
      if rawTranslation < 0 { return rubberBand(rawTranslation, limit: width, maxTravel: 28) }

      if rawTranslation > width { return width + rubberBand(rawTranslation - width, limit: width, maxTravel: 32) }

      return rawTranslation
    case .forward:
      if rawTranslation > 0 { return width + rubberBand(rawTranslation, limit: width, maxTravel: 28) }

      if rawTranslation < -width { return rubberBand(rawTranslation + width, limit: width, maxTravel: 32) }

      return width + rawTranslation
    }
  }

  static func metrics(topX: CGFloat, width: CGFloat, hasDestination: Bool) -> HistorySheetMetrics {
    guard width > 0 else {
      return HistorySheetMetrics(
        topX: 0, underX: 0, underClipWidth: 0, dimOpacity: 0, shadowOpacity: 0, edgeOpacity: 0, open: 0)
    }

    guard hasDestination else {
      let edgeFade = Float(min(abs(topX) / 28, 1))

      return HistorySheetMetrics(
        topX: topX, underX: 0, underClipWidth: max(0, min(width, topX)), dimOpacity: 0,
        shadowOpacity: topX > 0 ? edgeFade * 0.75 : 0, edgeOpacity: edgeFade * maxEdgeOpacity, open: 0)
    }

    let clamped = min(max(topX, 0), width)
    let open = clamped / width
    let parallax = min(width * parallaxShare, maxParallax)
    let underX = -parallax * (1 - open)
    let dimOpacity = maxDimOpacity * Float(1 - open)
    let edgeFade = Float(min(clamped / 32, 1) * min((width - clamped) / 48, 1))

    return HistorySheetMetrics(
      topX: topX, underX: underX, underClipWidth: clamped, dimOpacity: dimOpacity, shadowOpacity: edgeFade,
      edgeOpacity: edgeFade * maxEdgeOpacity, open: open)
  }

  static func shouldCommit(
    rawTranslation: CGFloat, velocity: CGFloat, direction: HistoryDirection, width: CGFloat, canNavigate: Bool
  ) -> Bool {
    guard canNavigate, width > 0 else { return false }

    let sign = direction.sign
    let travel = rawTranslation * sign
    let speed = velocity * sign
    let threshold = commitDistance(for: width)

    if speed <= -cancelVelocity { return false }

    if travel >= threshold { return true }

    if travel >= minFlickTravel, speed >= flickVelocity { return true }

    let projected = travel + speed * projectionSeconds

    return travel >= minProjectionTravel && speed >= minProjectionVelocity && projected >= threshold
  }
}

struct HistorySwipeVelocity {
  private struct Sample {
    let time: Double
    let delta: CGFloat
  }

  private static let window: Double = 0.08
  private static let staleAfter: Double = 0.07
  private static let maxSpeed: CGFloat = 6000
  private var samples: [Sample] = []

  mutating func reset() { samples.removeAll(keepingCapacity: true) }

  mutating func record(delta: CGFloat, at time: Double) {
    samples.append(Sample(time: time, delta: delta))
    let cutoff = time - Self.window

    samples.removeAll { $0.time < cutoff }
  }

  func velocity(at now: Double) -> CGFloat {
    guard let last = samples.last, now - last.time <= Self.staleAfter else { return 0 }

    let cutoff = now - Self.window
    let recent = samples.filter { $0.time >= cutoff }

    guard recent.count >= 2, let first = recent.first else {
      let span = max(now - last.time, 1.0 / 120.0)

      return clamp(last.delta / span)
    }

    let total = recent.reduce(CGFloat(0)) { $0 + $1.delta }
    let span = max(last.time - first.time, 1.0 / 120.0)

    return clamp(total / span)
  }

  private func clamp(_ value: CGFloat) -> CGFloat {
    min(max(value, -Self.maxSpeed), Self.maxSpeed)
  }
}

struct HistorySwipeArm {
  private(set) var armed = false

  mutating func reset() { armed = false }

  mutating func update(travel: CGFloat, width: CGFloat, canNavigate: Bool) -> Bool {
    guard canNavigate, width > 0 else {
      armed = false

      return false
    }

    let threshold = HistorySwipePhysics.commitDistance(for: width)

    if armed {
      if travel < threshold - HistorySwipePhysics.hysteresis { armed = false }

      return false
    }

    guard travel >= threshold else { return false }

    armed = true

    return true
  }
}

struct HistorySwipeSpring {
  let start: CGFloat
  let target: CGFloat
  let initialVelocity: CGFloat
  let omega: Double
  let clampBounds: ClosedRange<CGFloat>?
  let maxDuration: Double

  init(
    from start: CGFloat, to target: CGFloat, velocity: CGFloat, response: Double,
    clampBounds: ClosedRange<CGFloat>? = nil, maxDuration: Double = 0.55
  ) {
    let omega = (2 * Double.pi) / max(response, 0.05)
    let x0 = start - target
    let maxCarry = CGFloat(omega) * abs(x0)
    let boundedVelocity: CGFloat

    if x0 != 0, (velocity > 0) != (x0 > 0) {
      boundedVelocity = min(max(velocity, -maxCarry), maxCarry)
    } else {
      boundedVelocity = velocity
    }

    self.start = start
    self.target = target
    initialVelocity = boundedVelocity
    self.omega = omega
    self.clampBounds = clampBounds
    self.maxDuration = maxDuration
  }

  func evaluate(at elapsed: Double) -> (position: CGFloat, velocity: CGFloat, settled: Bool) {
    let t = max(0, elapsed)

    guard t < maxDuration else { return (target, 0, true) }

    let x0 = Double(start - target)
    let v0 = Double(initialVelocity)
    let decay = exp(-omega * t)
    let slope = v0 + omega * x0
    let offset = (x0 + slope * t) * decay
    let speed = (v0 - omega * slope * t) * decay
    var position = target + CGFloat(offset)

    if let clampBounds {
      let clamped = min(max(position, clampBounds.lowerBound), clampBounds.upperBound)

      if clamped != position { return (target, 0, true) }

      position = clamped
    }

    let settled = abs(position - target) < 1.0 && abs(speed) < 25

    return settled ? (target, 0, true) : (position, CGFloat(speed), false)
  }
}
