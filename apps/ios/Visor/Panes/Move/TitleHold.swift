import UIKit
import VisorKit

// oxlint-disable-next-line visor/comments -- UIKit can hold back a long press's action until the finger lifts
/// Picks a pane up once a finger has rested on its title, and carries it until the finger lifts. It calls the panes
/// itself, because on some launches UIKit kept a long press waiting on the title's own menu until the finger lifted.
final class TitleHold: UIGestureRecognizer {
  private static let rest = 0.35
  private static let slack: CGFloat = 8
  private static let recent = 0.1
  private static let coast = 0.25

  private let panes: PhonePaneStore
  private var landed = CGPoint.zero
  private var landedAt: TimeInterval = 0
  private var resting: Task<Void, Never>?
  private var carrying = false
  private var trail: [(at: TimeInterval, point: CGPoint)] = []

  init(panes: PhonePaneStore) {
    self.panes = panes
    super.init(target: nil, action: nil)
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = touches.first, resting == nil else { return }

    landed = touch.location(in: nil)
    landedAt = event.timestamp
    resting = Task { [weak self] in
      try? await Task.sleep(for: .seconds(Self.rest))

      if !Task.isCancelled { self?.pickUp() }
    }
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    let point = location(in: nil)

    // oxlint-disable-next-line visor/comments -- a busy main thread delivers moves before a timer that came due first
    if !carrying, event.timestamp - landedAt >= Self.rest { pickUp() }

    if carrying {
      trail.append((event.timestamp, point))
      panes.carry(to: point)
      state = .changed
    } else if hypot(point.x - landed.x, point.y - landed.y) > Self.slack {
      state = .failed
    }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    guard carrying else {
      state = .failed

      return
    }

    carrying = false
    if panes.drop(heading: heading(at: event.timestamp)) { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    state = .ended
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    state = carrying ? .cancelled : .failed
  }

  override func reset() {
    super.reset()
    resting?.cancel()
    resting = nil
    if carrying { panes.putDown() }
    carrying = false
    trail = []
  }

  override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

  private func heading(at now: TimeInterval) -> CGPoint? {
    let recent = trail.drop { now - $0.at > Self.recent }

    guard let first = recent.first, let last = recent.last, last.at > first.at else { return nil }

    let coast = Self.coast / (last.at - first.at)

    return CGPoint(
      x: last.point.x + (last.point.x - first.point.x) * coast,
      y: last.point.y + (last.point.y - first.point.y) * coast)
  }

  private func pickUp() {
    guard state == .possible, panes.pickUp(at: landed) else { return }

    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    carrying = true
    state = .began
  }
}
