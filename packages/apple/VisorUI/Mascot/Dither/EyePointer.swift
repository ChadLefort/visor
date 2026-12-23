import SwiftUI

#if os(macOS)
  final class EyePointer: NSResponder {
    private weak var eye: NSView?
    private weak var page: NSView?
    private let moved: () -> Void
    private var area: NSTrackingArea?

    init(for eye: NSView, moved: @escaping () -> Void) {
      self.eye = eye
      self.moved = moved
      super.init()

      let area = NSTrackingArea(rect: .zero, options: [.mouseMoved, .activeAlways, .inVisibleRect], owner: self)

      page = eye.window?.contentView
      page?.addTrackingArea(area)
      self.area = area
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    var point: CGPoint? { eye?.window?.mouseLocationOutsideOfEventStream }

    override func mouseMoved(with event: NSEvent) { moved() }

    func stop() { area.map { page?.removeTrackingArea($0) } }
  }
#else
  final class EyePointer: UIGestureRecognizer {
    private(set) var point: CGPoint?
    private let moved: () -> Void

    init(for eye: UIView, moved: @escaping () -> Void) {
      self.moved = moved
      super.init(target: nil, action: nil)
      cancelsTouchesInView = false
      delaysTouchesEnded = false
      eye.window?.addGestureRecognizer(self)
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) { follow(touches) }
    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) { follow(touches) }
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { lift(event) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { lift(event) }

    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

    override func reset() {
      super.reset()
      point = nil
      moved()
    }

    func stop() { view?.removeGestureRecognizer(self) }

    private func follow(_ touches: Set<UITouch>) {
      point = touches.first?.location(in: nil)
      moved()
    }

    private func lift(_ event: UIEvent) {
      let left = event.touches(for: self)?.contains { $0.phase != .ended && $0.phase != .cancelled }

      if left != true { state = .failed }
    }
  }
#endif
