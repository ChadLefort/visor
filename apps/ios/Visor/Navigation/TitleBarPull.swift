import SwiftUI
import UIKit
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI never sees touches on UIKit's navigation bars
// The navigation bars are UIKit's, so SwiftUI never sees their touches. This finds each tab's bar and adds a
// pull-down of its own, which runs beside the bar's taps.
struct TitleBarPull: UIViewRepresentable {
  let pulling: (CGFloat) -> Void
  let pulled: (Bool) -> Void
  // swiftlint:disable:next unused_declaration - a new pane or tab makes SwiftUI call updateUIView, which attaches to its bar
  let shown: [PaneID: Place]

  func makeUIView(context: Context) -> Finder {
    Finder(pull: context.coordinator)
  }

  func updateUIView(_ view: Finder, context: Context) {
    context.coordinator.pulling = pulling
    context.coordinator.pulled = pulled
    view.attach()
  }

  func makeCoordinator() -> Pull { Pull(pulling: pulling, pulled: pulled) }

  final class Finder: UIView {
    private let pull: Pull

    init(pull: Pull) {
      self.pull = pull
      super.init(frame: .zero)
      isUserInteractionEnabled = false
    }

    required init?(coder: NSCoder) { nil }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      attach()
    }

    // oxlint-disable-next-line visor/comments -- a tab builds its navigation controller the first time it shows
    // A tab builds its navigation controller the first time it shows, so this looks again a moment later.
    func attach() {
      Task { @MainActor [weak self] in
        guard let self else { return }

        for tabs in Self.tabBarControllers(under: window?.rootViewController) {
          for controller in Self.navigationControllers(under: tabs) { pull.attach(to: controller.navigationBar) }
        }
      }
    }

    private static func tabBarControllers(under controller: UIViewController?) -> [UITabBarController] {
      if let tabs = controller as? UITabBarController { return [tabs] }

      return controller?.children.flatMap { tabBarControllers(under: $0) } ?? []
    }

    private static func navigationControllers(under controller: UIViewController) -> [UINavigationController] {
      let own = (controller as? UINavigationController).map { [$0] } ?? []
      let children = (controller as? UITabBarController)?.viewControllers ?? controller.children

      return own + children.flatMap { navigationControllers(under: $0) }
    }
  }

  final class Pull: NSObject, UIGestureRecognizerDelegate {
    private static let name = "visor.title-pull"
    static let distance: CGFloat = 110

    var pulling: (CGFloat) -> Void
    var pulled: (Bool) -> Void
    private var armed = false
    private var touchedAt: CGFloat = 0

    init(pulling: @escaping (CGFloat) -> Void, pulled: @escaping (Bool) -> Void) {
      self.pulling = pulling
      self.pulled = pulled
    }

    func attach(to bar: UINavigationBar) {
      guard bar.gestureRecognizers?.contains(where: { $0.name == Self.name }) != true else { return }

      let pan = UIPanGestureRecognizer(target: self, action: #selector(moved))

      pan.name = Self.name
      pan.delegate = self
      bar.addGestureRecognizer(pan)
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
      guard let pan = gesture as? UIPanGestureRecognizer else { return false }

      let velocity = pan.velocity(in: pan.view)

      return velocity.y > 0 && velocity.y > abs(velocity.x)
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
      touchedAt = touch.location(in: nil).y

      return true
    }

    func gestureRecognizer(
      _ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool { true }
  }
}
