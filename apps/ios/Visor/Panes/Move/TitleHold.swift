import UIKit
import VisorKit

// oxlint-disable-next-line visor/comments -- UIKit can hold back a long press's action until the finger lifts
/// Picks a pane up once a finger has rested on its title, and carries it until the finger lifts. It calls the panes
/// itself, because on some launches UIKit kept a long press waiting on the title's own menu until the finger lifted.
final class TitleHold: UIGestureRecognizer {
  private static let rest = Duration.milliseconds(350)
  private static let slack: CGFloat = 8

  private let panes: PhonePaneStore
  private var landed = CGPoint.zero
  private var resting: Task<Void, Never>?
  private var carrying = false

  init(panes: PhonePaneStore) {
    self.panes = panes
    super.init(target: nil, action: nil)
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = touches.first, resting == nil else { return }

    landed = touch.location(in: nil)
    resting = Task { [weak self] in
      try? await Task.sleep(for: Self.rest)

      if !Task.isCancelled { self?.pickUp() }
    }
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    let point = location(in: nil)

    if carrying {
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

    if panes.mover?.next != nil { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    carrying = false
    panes.drop()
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
  }

  override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

  private func pickUp() {
    guard state == .possible, panes.pickUp(at: landed) else { return }

    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    carrying = true
    state = .began
  }
}
