import SwiftUI
import UIKit
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI never sees touches on UIKit's navigation bars
/// Pulling a page's title down opens the palette, and holding it picks its pane up. Both recognizers sit on the window,
/// since SwiftUI builds new navigation bars as it goes.
struct TitleBarPull: UIViewRepresentable {
  let panes: PhonePaneStore
  let pulling: (CGFloat) -> Void
  let pulled: (Bool) -> Void

  func makeUIView(context: Context) -> Holder { Holder(pull: context.coordinator) }

  func updateUIView(_ view: Holder, context: Context) {
    context.coordinator.pulling = pulling
    context.coordinator.pulled = pulled
  }

  func makeCoordinator() -> Pull { Pull(panes: panes, pulling: pulling, pulled: pulled) }

  final class Holder: UIView {
    private let pull: Pull

    init(pull: Pull) {
      self.pull = pull
      super.init(frame: .zero)
      isUserInteractionEnabled = false
    }

    required init?(coder: NSCoder) { nil }

    override func willMove(toWindow window: UIWindow?) {
      super.willMove(toWindow: window)

      for gesture in pull.gestures {
        self.window?.removeGestureRecognizer(gesture)
        window?.addGestureRecognizer(gesture)
      }
    }
  }

  final class Pull: NSObject, UIGestureRecognizerDelegate {
    static let distance: CGFloat = 110

    private let panes: PhonePaneStore
    var pulling: (CGFloat) -> Void
    var pulled: (Bool) -> Void
    private var armed = false
    private var touchedAt: CGFloat = 0
    private weak var title: UIView?
    private(set) var gestures: [UIGestureRecognizer] = []

    init(panes: PhonePaneStore, pulling: @escaping (CGFloat) -> Void, pulled: @escaping (Bool) -> Void) {
      self.panes = panes
      self.pulling = pulling
      self.pulled = pulled
      super.init()

      gestures = [UIPanGestureRecognizer(target: self, action: #selector(moved)), TitleHold(panes: panes)]
      for gesture in gestures { gesture.delegate = self }
    }

    @objc private func moved(_ pan: UIPanGestureRecognizer) {
      // oxlint-disable-next-line visor/comments -- a pan's translation starts only once it begins
      // Measured from where the finger went down: the pan's own translation starts only when it begins, after the
      // finger has moved, and a quick pull lost enough that way to fall short.
      let progress = min(max((pan.location(in: nil).y - touchedAt) / Self.distance, 0), 1.2)

      switch pan.state {
      case .began: armed = false
      case .changed:
        pulling(progress)

        if (progress >= 0.6) != armed {
          armed = progress >= 0.6
          if armed { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
        }
      case .ended: pulled(armed || pan.velocity(in: pan.view).y > 900)
      default: pulled(false)
      }
    }

    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
      guard let pan = gesture as? UIPanGestureRecognizer else { return true }

      guard panes.mover == nil else { return false }

      let velocity = pan.velocity(in: pan.view)

      return velocity.y > 0 && velocity.y > abs(velocity.x)
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
      let views = sequence(first: touch.view, next: { $0?.superview }).compactMap { $0 }

      guard PaneTouches.isPage(touch.view), let bar = views.lazy.compactMap({ $0 as? UINavigationBar }).first else {
        return false
      }

      if gesture is TitleHold {
        // oxlint-disable-next-line visor/comments -- UIKit puts a title inside a control of its own, like a bar button
        title = bar.topItem?.titleView ?? Self.menu(under: touch, in: bar, among: views)
        if let title, touch.view?.isDescendant(of: title) == true { return true }

        // oxlint-disable-next-line visor/comments -- iOS opens a bar button's own menu when it is held
        return !views.contains { $0 is UIControl }
      }

      touchedAt = touch.location(in: nil).y

      return true
    }

    private static func menu(under touch: UITouch, in bar: UINavigationBar, among views: [UIView]) -> UIView? {
      guard TitleMark.marks(in: bar).contains(where: { $0.bounds.contains(touch.location(in: $0)) }) else { return nil }

      return views.first { $0 is UIControl }
    }

    func gestureRecognizer(
      _ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool { gesture is UIPanGestureRecognizer }

    // oxlint-disable-next-line visor/comments -- a title's button or menu takes a touch as it lands, which would end the hold
    func gestureRecognizer(
      _ gesture: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer
    ) -> Bool {
      guard gesture is TitleHold, let title else { return false }

      return other.view?.isDescendant(of: title) == true
    }
  }
}

// oxlint-disable-next-line visor/comments -- UIKit knows a title only in the middle of its bar, and a menu elsewhere looks like a button
/// Goes behind a title that is a menu at the bar's leading side, so holding it is told from holding a button.
struct TitleMark: UIViewRepresentable {
  func makeUIView(context: Context) -> Mark {
    let mark = Mark()

    mark.isUserInteractionEnabled = false

    return mark
  }

  func updateUIView(_ view: Mark, context: Context) {}

  static func marks(in view: UIView) -> [UIView] {
    view.subviews.flatMap { $0 is Mark ? [$0] : marks(in: $0) }
  }

  final class Mark: UIView {}
}
