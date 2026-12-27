import SwiftUI
import UIKit
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI never hears touches on UIKit's navigation bars
/// Focuses the pane a finger comes down in before the button under it acts. The recognizer sits on the window and never
/// recognizes anything, so it takes nothing from the page.
struct PaneTouches: UIViewRepresentable {
  @Environment(AppModel.self) private var app

  func makeUIView(context: Context) -> Finder { Finder(panes: app.panes) }

  func updateUIView(_ view: Finder, context: Context) {}

  // oxlint-disable-next-line visor/comments -- composers, sheets and the palette are drawn outside every tab view
  /// Only a pane's own page is inside a tab view, so a touch on what covers the panes changes nothing.
  static func isPage(_ view: UIView?) -> Bool {
    sequence(first: view as UIResponder?, next: { $0?.next }).contains { $0 is UITabBarController }
  }

  final class Finder: UIView {
    private let panes: PhonePaneStore
    private let touches: Touches

    init(panes: PhonePaneStore) {
      self.panes = panes
      touches = Touches()
      super.init(frame: .zero)
      isUserInteractionEnabled = false
      touches.landed = { [weak self] in self?.focus(from: $0, at: $1) }
      NotificationCenter.default.addObserver(
        self, selector: #selector(focused), name: UIAccessibility.elementFocusedNotification, object: nil)
    }

    required init?(coder: NSCoder) { nil }

    override func willMove(toWindow window: UIWindow?) {
      super.willMove(toWindow: window)
      self.window?.removeGestureRecognizer(touches)
      window?.addGestureRecognizer(touches)
    }

    @objc private func focused(_ notification: Notification) {
      guard panes.several, let element = notification.userInfo?[UIAccessibility.focusedElementUserInfoKey] as? NSObject,
        let view = Self.view(holding: element), let window
      else { return }

      let frame = window.convert(element.accessibilityFrame, from: window.screen.coordinateSpace)

      focus(from: view, at: CGPoint(x: frame.midX, y: frame.midY))
    }

    private func focus(from view: UIView?, at point: CGPoint) {
      guard panes.several, PaneTouches.isPage(view),
        let pane = panes.frames.panes.first(where: { $0.value.visible && $0.value.frame.contains(point) })?.key
      else { return }

      panes.focus(pane)
    }

    private static func view(holding element: NSObject) -> UIView? {
      let container = #selector(getter: UIAccessibilityElement.accessibilityContainer)
      var next: NSObject? = element

      while let current = next {
        if let view = current as? UIView { return view }

        next =
          current.responds(to: container)
          ? current.perform(container)?.takeUnretainedValue() as? NSObject : nil
      }

      return nil
    }
  }

  final class Touches: UIGestureRecognizer {
    var landed: (UIView?, CGPoint) -> Void = { _, _ in }

    init() {
      super.init(target: nil, action: nil)
      cancelsTouchesInView = false
      delaysTouchesBegan = false
      delaysTouchesEnded = false
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      if let touch = touches.first { landed(touch.view, touch.location(in: view)) }

      state = .failed
    }

    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }
  }
}

// oxlint-disable-next-line visor/comments -- focusing a pane ends typing, so it has to come before a field takes the keyboard
/// Reports a finger as it comes down on something of a pane's that isn't in its page, which `PaneTouches` leaves alone.
struct PaneTouch: UIGestureRecognizerRepresentable {
  let landed: () -> Void

  func makeUIGestureRecognizer(context: Context) -> PaneTouches.Touches {
    let touches = PaneTouches.Touches()

    touches.landed = { _, _ in landed() }

    return touches
  }
}
