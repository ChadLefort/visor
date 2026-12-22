import CoreGraphics

public enum NewTabWalk {
  public enum Step: Sendable {
    case up, down, left, right
  }

  public static func next(from stop: String, _ step: Step, frames: [String: CGRect]) -> String? {
    guard let here = frames[stop] else { return nil }

    let others = frames.filter { $0.key != stop }

    switch step {
    case .left, .right:
      let ahead = others.filter { _, there in
        there.midY > here.minY && there.midY < here.maxY
          && (step == .right ? there.minX > here.minX : there.minX < here.minX)
      }

      return ahead.min { abs($0.value.minX - here.minX) < abs($1.value.minX - here.minX) }?.key
    case .up, .down:
      let ahead = others.filter { step == .down ? $0.value.midY > here.maxY : $0.value.midY < here.minY }

      guard let line = ahead.min(by: { abs($0.value.midY - here.midY) < abs($1.value.midY - here.midY) })?.value else {
        return nil
      }

      return ahead.filter { $0.value.midY > line.minY && $0.value.midY < line.maxY }
        .min { away($0.value, here) < away($1.value, here) }?.key
    }
  }

  private static func away(_ there: CGRect, _ here: CGRect) -> (CGFloat, CGFloat) {
    (abs(there.midX - here.midX), there.minX)
  }
}
