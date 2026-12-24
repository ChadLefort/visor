import SwiftUI

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI's onHover stops in a pane whose Chromium page had the keys
  /// `onHover` for a control that shares its pane with a web page.
  func onPointer(_ changed: @escaping (Bool) -> Void) -> some View {
    background { PointerTracker(changed: changed) }
  }
}

private struct PointerTracker: NSViewRepresentable {
  let changed: (Bool) -> Void

  func makeNSView(context: Context) -> PointerTrackingView { PointerTrackingView() }

  func updateNSView(_ view: PointerTrackingView, context: Context) { view.changed = changed }
}

private final class PointerTrackingView: NSView {
  var changed: (Bool) -> Void = { _ in }

  override init(frame: CGRect) {
    super.init(frame: frame)
    // oxlint-disable-next-line visor/comments -- since macOS 14 a view that doesn't clip has a visibleRect larger than its bounds
    // Without it the tracked rect reaches past the control, and neighbours light up together.
    clipsToBounds = true
    addTrackingArea(
      NSTrackingArea(
        rect: .zero, options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func mouseEntered(with event: NSEvent) { changed(true) }

  override func mouseExited(with event: NSEvent) { changed(false) }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window == nil { changed(false) }
  }
}
