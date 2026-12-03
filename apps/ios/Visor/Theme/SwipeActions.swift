import SwiftUI

extension View {
  func iconSwipeActions<Actions: View>(
    edge: HorizontalEdge = .trailing, allowsFullSwipe: Bool = true, @ViewBuilder actions: () -> Actions
  ) -> some View {
    // swiftlint:disable:next swipe_actions - the one place rows get swipe buttons, shown icon-only
    swipeActions(edge: edge, allowsFullSwipe: allowsFullSwipe) { actions().labelStyle(.iconOnly) }
  }

  func swipe(_ kind: SwipeKind) -> some View {
    tint(kind.color)
  }
}

enum SwipeKind {
  case destroy, archive, done, undo, snooze, pin, run, other

  var color: Color {
    switch self {
    case .destroy: Palette.red
    case .archive: Palette.purple
    case .done: Palette.green
    case .undo: Palette.orange
    case .snooze: Palette.cyan
    case .pin: Palette.yellow
    case .run: Palette.teal
    case .other: Palette.blue
    }
  }
}
