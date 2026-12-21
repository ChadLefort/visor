import SwiftUI

// oxlint-disable-next-line visor/comments -- how SwiftUI gestures wait on a scroll view
// Inside a scroll view, SwiftUI holds a gesture back until the scroll view's pan fails, which for a
// finger held still is only when it lifts, and a long press sequenced before a drag stops the scroll view
// scrolling from where it starts.
/// A press held still for `duration`, then each move until the finger lifts, and a tap that lands only when the
/// hold doesn't.
struct ScrollHold: UIViewRepresentable {
  let duration: Duration
  var pressing: (Bool) -> Void = { _ in }
  var tapped: (() -> Void)?
  let changed: (UIGestureRecognizer.State, CGPoint) -> Void

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> UIView {
    let view = UIView()
    let press = Press(target: context.coordinator, action: #selector(Coordinator.pressed(_:)))

    press.coordinator = context.coordinator
    press.duration = duration
    view.addGestureRecognizer(press)

    if tapped != nil {
      view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap)))
    }

    return view
  }

  func updateUIView(_ view: UIView, context: Context) {
    context.coordinator.pressing = pressing
    context.coordinator.tapped = tapped
    context.coordinator.changed = changed
  }

  final class Coordinator: NSObject {
    var pressing: (Bool) -> Void = { _ in }
    var tapped: (() -> Void)?
    var changed: (UIGestureRecognizer.State, CGPoint) -> Void = { _, _ in }
    private let impact = UIImpactFeedbackGenerator(style: .medium)

    func touched() {
      impact.prepare()
      pressing(true)
    }

    func letGo() { pressing(false) }

    @objc func tap() { tapped?() }

    @objc func pressed(_ press: UIGestureRecognizer) {
      if press.state == .began { impact.impactOccurred() }

      changed(press.state, press.location(in: nil))
    }
  }

  // oxlint-disable-next-line visor/comments -- UIKit menus and drags hold long presses back
  // The context menu and drag interactions around a hold keep every UILongPressGestureRecognizer
  // under them back until a still finger lifts.
  final class Press: UIGestureRecognizer {
    weak var coordinator: Coordinator?
    var duration = Duration.zero
    private var start: CGPoint?
    private var hold: Task<Void, Never>?

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesBegan(touches, with: event)

      guard start == nil, let touch = touches.first else {
        state = .failed
        return
      }

      start = touch.location(in: nil)
      hold = Task { [weak self, duration] in
        try? await Task.sleep(for: duration)

        guard let self, !Task.isCancelled, state == .possible else { return }

        state = .began
      }
      coordinator?.touched()
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesMoved(touches, with: event)

      guard let start, let point = touches.first?.location(in: nil) else { return }

      if state == .possible {
        if hypot(point.x - start.x, point.y - start.y) > 10 { state = .failed }
      } else {
        state = .changed
      }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesEnded(touches, with: event)
      state = state == .possible ? .failed : .ended
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
      super.touchesCancelled(touches, with: event)
      state = state == .possible ? .failed : .cancelled
    }

    override func reset() {
      super.reset()
      hold?.cancel()
      hold = nil
      start = nil
      coordinator?.letGo()
    }

    // oxlint-disable-next-line visor/comments -- UIScrollView's pan stalls behind a waiting recognizer
    // A scroll view's pan mustn't wait for the hold, or the list stalls under a finger.
    override func shouldBeRequiredToFail(by other: UIGestureRecognizer) -> Bool {
      !(other.view is UIScrollView)
    }
  }
}
