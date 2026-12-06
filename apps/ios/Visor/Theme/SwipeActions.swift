import SwiftUI

extension View {
  func iconSwipeActions<Actions: View>(
    edge: HorizontalEdge = .trailing, allowsFullSwipe: Bool = true, @ViewBuilder actions: () -> Actions
  ) -> some View {
    modifier(IconSwipeActions(edge: edge, allowsFullSwipe: allowsFullSwipe, actions: actions()))
  }

  func swipe(_ kind: SwipeKind) -> some View {
    tint(kind.color)
  }

  // oxlint-disable-next-line visor/comments
  /// A list row's background doesn't take the environment of the row it's set on, so it's told outright
  /// when the row's swipe buttons show.
  func swipeRowBackground(_ color: Color = Palette.panel) -> some View {
    modifier(SwipeRowBackground(color: color))
  }
}

private struct SwipeRowBackground: ViewModifier {
  let color: Color
  @State private var open = false

  func body(content: Content) -> some View {
    content
      .onPreferenceChange(SwipeOpenKey.self) { open = $0 }
      .listRowBackground(SwipeRowPanel(color: color).environment(\.swipeOpen, open))
  }
}

private struct IconSwipeActions<Actions: View>: ViewModifier {
  let edge: HorizontalEdge
  let allowsFullSwipe: Bool
  let actions: Actions
  @Environment(\.swipeOpen) private var outer
  @State private var open = false

  func body(content: Content) -> some View {
    content
      .environment(\.swipeOpen, open || outer)
      .preference(key: SwipeOpenKey.self, value: open)
      // swiftlint:disable:next swipe_actions - the one place rows get swipe buttons, shown icon-only
      .swipeActions(edge: edge, allowsFullSwipe: allowsFullSwipe) {
        actions.labelStyle(.iconOnly)
      } onPresentationChanged: {
        open = $0
      }
  }
}

struct SwipeRowPanel: View {
  @Environment(\.swipeOpen) private var open
  @Environment(\.rowCorners) private var corners
  let color: Color

  var body: some View {
    UnevenRoundedRectangle(cornerRadii: open ? pill : corners)
      .fill(color)
      .animation(.snappy, value: open)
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
