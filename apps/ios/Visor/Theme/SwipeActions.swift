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
  /// when the row's swipe buttons show, or a row beside it slides out and it rounds the corners facing it.
  func swipeRowBackground<ID: Hashable & Sendable>(
    _ color: Color = Palette.panel, row id: ID, of ids: [ID], swiped: Binding<ID?>
  ) -> some View {
    let index = ids.firstIndex(of: id)

    return modifier(
      SwipeRowBackground(
        color: color, id: id, above: index.flatMap { $0 > ids.startIndex ? ids[$0 - 1] : nil },
        below: index.flatMap { $0 + 1 < ids.endIndex ? ids[$0 + 1] : nil }, swiped: swiped))
  }
}

private struct SwipeRowBackground<ID: Hashable & Sendable>: ViewModifier {
  let color: Color
  let id: ID
  let above: ID?
  let below: ID?
  @Binding var swiped: ID?

  func body(content: Content) -> some View {
    let open = swiped == id
    let top = above != nil && swiped == above
    let bottom = below != nil && swiped == below
    let corner = SwipeRowPanel.neighborCorner

    content
      .onPreferenceChange(SwipeOpenKey.self) { [id, swiped = $swiped] shown in
        if shown {
          swiped.wrappedValue = id
        } else if swiped.wrappedValue == id {
          swiped.wrappedValue = nil
        }
      }
      .listRowSeparator(open || top ? .hidden : .automatic, edges: .top)
      .listRowSeparator(open || bottom ? .hidden : .automatic, edges: .bottom)
      .listRowBackground(
        SwipeRowPanel(color: color)
          .environment(\.swipeOpen, open)
          .environment(
            \.rowCorners,
            RectangleCornerRadii(
              topLeading: top ? corner : 0, bottomLeading: bottom ? corner : 0, bottomTrailing: bottom ? corner : 0,
              topTrailing: top ? corner : 0)))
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
  static let neighborCorner: CGFloat = 22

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
