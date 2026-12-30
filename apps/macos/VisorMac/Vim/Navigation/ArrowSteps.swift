import SwiftUI
import VisorKit

extension View {
  func stepsWithArrows(_ move: @escaping (MoveCommandDirection) -> Void) -> some View {
    modifier(ArrowSteps(move: move))
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI's onMoveCommand never hears keys given to an NSHostingView inside it, so a `PageScroll` hands its arrow keys to the steps around it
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

// oxlint-disable-next-line visor/comments -- SwiftUI's focusable() has no view AppKit can make first responder, so this marks where the steps are among a page's views
final class ArrowStepsView: ClickThroughView {
  fileprivate var focus: () -> Void

  init(focus: @escaping () -> Void) {
    self.focus = focus
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  // oxlint-disable-next-line visor/comments -- @FocusState doesn't take first responder from another AppKit view
  func takeKeys() {
    if let holder = window?.firstResponder as? NSView, !isDescendant(of: holder) { window?.makeFirstResponder(nil) }

    focus()
  }
}
