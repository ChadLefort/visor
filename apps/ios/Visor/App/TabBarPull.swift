import SwiftUI
import UIKit

// oxlint-disable-next-line visor/comments
// The tab bar is the system's, so SwiftUI never sees its touches. This finds the bar and adds a pull-down of
// its own, which runs beside the bar's taps and sideways drags.
struct TabBarPull: UIViewRepresentable {
  let pulled: () -> Void

  func makeUIView(context: Context) -> Finder {
    Finder(pull: context.coordinator)
  }

  func updateUIView(_ view: Finder, context: Context) {
    context.coordinator.pulled = pulled
  }

  func makeCoordinator() -> Pull { Pull(pulled: pulled) }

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
      Task { @MainActor [weak self] in self?.attach() }
    }

    private func attach() {
      guard let bar = Self.tabBarController(in: window?.rootViewController)?.tabBar else { return }

      pull.attach(to: bar)
    }

    private static func tabBarController(in controller: UIViewController?) -> UITabBarController? {
      guard let controller else { return nil }

      if let tabs = controller as? UITabBarController { return tabs }

      return (controller.children + [controller.presentedViewController].compactMap { $0 })
        .lazy.compactMap { tabBarController(in: $0) }.first
    }
  }

  final class Pull: NSObject, UIGestureRecognizerDelegate {
    var pulled: () -> Void
    private weak var bar: UITabBar?
    private var fired = false

    init(pulled: @escaping () -> Void) {
      self.pulled = pulled
    }

    func attach(to bar: UITabBar) {
      guard self.bar !== bar else { return }

      let pan = UIPanGestureRecognizer(target: self, action: #selector(moved))

      pan.delegate = self
      pan.cancelsTouchesInView = true
      bar.addGestureRecognizer(pan)
      self.bar = bar
    }

    @objc private func moved(_ pan: UIPanGestureRecognizer) {
      switch pan.state {
      case .began: fired = false
      case .changed:
        if !fired, pan.translation(in: pan.view).y > 24 {
          fired = true
          UIImpactFeedbackGenerator(style: .medium).impactOccurred()
          pulled()
        }
      default: break
      }
    }

    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
      guard let pan = gesture as? UIPanGestureRecognizer else { return false }

      let velocity = pan.velocity(in: pan.view)

      return velocity.y > 0 && velocity.y > abs(velocity.x)
    }

    func gestureRecognizer(
      _ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool { true }
  }
}
