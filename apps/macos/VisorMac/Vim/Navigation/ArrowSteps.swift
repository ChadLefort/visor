import SwiftUI
import VisorKit

extension View {
  func stepsWithArrows(_ move: @escaping (MoveCommandDirection) -> Void) -> some View {
    modifier(ArrowSteps(move: move))
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI's onMoveCommand never hears keys an NSHostingView inside it was given
/// The steps around a `PageScroll`, which hands them the arrow keys its page was pressed with.
struct TakeArrowStep {
  fileprivate let take: (MoveCommandDirection) -> Void

  func callAsFunction(_ direction: MoveCommandDirection) { take(direction) }
}

extension EnvironmentValues {
  @Entry var arrowSteps: TakeArrowStep?
}

private struct ArrowSteps: ViewModifier {
  let move: (MoveCommandDirection) -> Void
  @Environment(\.vimCovered) private var covered
  @FocusState private var held: Bool

  func body(content: Content) -> some View {
    content
      .environment(
        \.arrowSteps,
        TakeArrowStep { direction in
          held = true
          move(direction)
        }
      )
      .focusable()
      .focused($held)
      .focusEffectDisabled()
      .onMoveCommand(perform: move)
      .background { if !covered { ArrowStepsAnchor { held = true } } }
  }
}

private struct ArrowStepsAnchor: NSViewRepresentable {
  let focus: () -> Void

  func makeNSView(context: Context) -> ArrowStepsView { ArrowStepsView(focus: focus) }

  func updateNSView(_ view: ArrowStepsView, context: Context) { view.focus = focus }
}

// oxlint-disable-next-line visor/comments -- SwiftUI's focusable() has no view of its own for AppKit to make first responder
/// Marks where the steps are, so landing on a page finds them among its views.
final class ArrowStepsView: NSView {
  fileprivate var focus: () -> Void

  init(focus: @escaping () -> Void) {
    self.focus = focus
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  // oxlint-disable-next-line visor/comments -- @FocusState doesn't take first responder from another AppKit view
  func takeKeys() {
    if let holder = window?.firstResponder as? NSView, !isDescendant(of: holder) { window?.makeFirstResponder(nil) }

    focus()
  }
}
