import SwiftUI

extension View {
  func iconSwipeActions<Actions: View>(
    edge: HorizontalEdge = .trailing, allowsFullSwipe: Bool = true, @ViewBuilder actions: () -> Actions
  ) -> some View {
    modifier(IconSwipeActions(edge: edge, allowsFullSwipe: allowsFullSwipe, actions: actions()))
  }

  func rowSwipesDisabled() -> some View {
    environment(\.rowSwipes, false)
  }

  func swipe(_ kind: SwipeKind) -> some View {
    tint(kind.color)
  }
}

private struct IconSwipeActions<Actions: View>: ViewModifier {
  let edge: HorizontalEdge
  let allowsFullSwipe: Bool
  let actions: Actions
  @Environment(\.swipeOpen) private var outer
  @Environment(\.rowSwipes) private var swipes
  @State private var open = false

  func body(content: Content) -> some View {
    if swipes {
      content
        .environment(\.swipeOpen, open || outer)
        .transformPreference(SwipeOpenKey.self) { $0 = $0 || open }
        // swiftlint:disable:next swipe_actions - the one place rows get swipe buttons, shown icon-only
        .swipeActions(edge: edge, allowsFullSwipe: allowsFullSwipe) {
          actions.labelStyle(.iconOnly)
        } onPresentationChanged: {
          open = $0
        }
    } else {
      content
    }
  }
}

struct SwipeRowPanel: View {
  static let corner: CGFloat = 22

  @Environment(\.swipeOpen) private var open
  @Environment(\.rowCorners) private var corners
  let color: Color

  var body: some View {
    UnevenRoundedRectangle(cornerRadii: open ? pill : corners)
      .fill(color)
      .animation(.snappy, value: open)
      .animation(.snappy, value: corners)
  }

  private var pill: RectangleCornerRadii {
    RectangleCornerRadii(topLeading: 26, bottomLeading: 26, bottomTrailing: 26, topTrailing: 26)
  }
}

struct SwipeOpenKey: PreferenceKey {
  static let defaultValue = false

  static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}

extension EnvironmentValues {
  @Entry fileprivate var swipeOpen = false
  @Entry fileprivate var rowSwipes = true
  @Entry var rowCorners = RectangleCornerRadii()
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
