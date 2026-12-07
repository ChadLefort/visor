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
  func swipeRowBackground<ID: Hashable>(_ color: Color = Palette.panel, row id: ID, of ids: [ID]) -> some View {
    let index = ids.firstIndex(of: id)

    return modifier(
      SwipeRowBackground(
        color: color, id: AnyHashable(id),
        above: index.flatMap { $0 > ids.startIndex ? AnyHashable(ids[$0 - 1]) : nil },
        below: index.flatMap { $0 + 1 < ids.endIndex ? AnyHashable(ids[$0 + 1]) : nil }))
  }

  func swipeRows() -> some View {
    modifier(SwipeRows())
  }
}

@Observable private final class SwipedRow {
  var id: AnyHashable?
}

private struct SwipeRows: ViewModifier {
  @State private var swiped = SwipedRow()

  func body(content: Content) -> some View {
    content.environment(\.swipedRow, swiped)
  }
}

private struct SwipeRowBackground: ViewModifier {
  let color: Color
  let id: AnyHashable
  let above: AnyHashable?
  let below: AnyHashable?
  @Environment(\.swipedRow) private var list
  @State private var own = SwipedRow()

  func body(content: Content) -> some View {
    let swiped = list ?? own
    let open = swiped.id == id
    let top = above != nil && swiped.id == above
    let bottom = below != nil && swiped.id == below
    let corner = SwipeRowPanel.corner

    content
      .background(CellClip(clips: !open))
      .onPreferenceChange(SwipeOpenKey.self) { [id] shown in
        if shown {
          swiped.id = id
        } else if swiped.id == id {
          swiped.id = nil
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

// oxlint-disable-next-line visor/comments
/// A list masks each row's cell to its card, which cuts the sliding pill square at the card's edge. Lifting the mask
/// while the row is open lets the pill slide past the edge, as it does on the Terminals cards.
private struct CellClip: UIViewRepresentable {
  let clips: Bool

  final class Coordinator {
    var mask: UIView?
    weak var cell: UIView?

    func restore() {
      guard let cell, cell.mask == nil, let mask else { return }

      mask.frame.origin.x = cell.bounds.midX - mask.frame.width / 2
      cell.mask = mask
      self.mask = nil
    }
  }

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> UIView {
    let view = UIView()

    view.isUserInteractionEnabled = false

    return view
  }

  func updateUIView(_ view: UIView, context: Context) {
    let clips = clips
    let saved = context.coordinator

    Task { @MainActor in
      var parent = view.superview

      while let current = parent, !(current is UICollectionViewCell) { parent = current.superview }
      guard let cell = parent else { return }

      if clips {
        saved.restore()
      } else if let mask = cell.mask {
        saved.mask = mask
        saved.cell = cell
        cell.mask = nil
      }
    }
  }

  static func dismantleUIView(_ view: UIView, coordinator: Coordinator) {
    coordinator.restore()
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
  @Entry var rowCorners = RectangleCornerRadii()
  @Entry fileprivate var swipedRow: SwipedRow?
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
