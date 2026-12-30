#if canImport(UIKit)
  import SwiftUI
  import UIKit

  // oxlint-disable-next-line visor/comments -- names what SwiftUI's own modifiers can't do here
  /// Tells when a swipe tried to close the sheet it is in while `interactiveDismissDisabled` kept it open. SwiftUI
  /// says nothing of it, and its `dismissalConfirmationDialog` lets an iPhone's sheet close.
  struct RefusedSwipe: UIViewRepresentable {
    let refused: () -> Void

    func makeUIView(context: Context) -> RefusedSwipeView { RefusedSwipeView() }

    func updateUIView(_ view: RefusedSwipeView, context: Context) { view.listener.refused = refused }
  }

  final class RefusedSwipeView: UIView {
    let listener = RefusedSwipeListener()

    override func didMoveToWindow() {
      super.didMoveToWindow()

      guard window != nil else { return }

      let owner = sequence(first: self as UIResponder, next: \.next).lazy.compactMap { $0 as? UIViewController }.first

      // oxlint-disable-next-line visor/comments -- UIKit makes a presentation controller for whoever asks
      // A controller inside the sheet makes up a presentation controller of its own when asked for one.
      guard let sheet = owner?.presentingViewController?.presentedViewController?.presentationController,
        sheet.delegate !== listener
      else { return }

      listener.sheets = sheet.delegate
      sheet.delegate = listener
    }
  }

  final class RefusedSwipeListener: NSObject, UIAdaptivePresentationControllerDelegate {
    var refused: () -> Void = {}
    nonisolated(unsafe) weak var sheets: (any UIAdaptivePresentationControllerDelegate)?

    func presentationControllerDidAttemptToDismiss(_ sheet: UIPresentationController) {
      sheets?.presentationControllerDidAttemptToDismiss?(sheet)
      refused()
    }

    nonisolated override func responds(to selector: Selector!) -> Bool {
      super.responds(to: selector) || sheets?.responds(to: selector) == true
    }

    nonisolated override func forwardingTarget(for selector: Selector!) -> Any? { sheets }
  }
#endif
