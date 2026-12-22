import SwiftUI

nonisolated struct ReorderDrag: Transferable, Hashable {
  let id: String

  static var transferRepresentation: some TransferRepresentation {
    ProxyRepresentation(exporting: { "\(prefix)\($0.id)" }, importing: parse)
  }

  private static let prefix = "reorder "

  private static func parse(_ text: String) throws -> ReorderDrag {
    guard text.hasPrefix(prefix) else { throw CocoaError(.coderReadCorrupt) }

    return ReorderDrag(id: String(text.dropFirst(prefix.count)))
  }
}

enum RowLift {
  case held, dropped, cancelled
}

struct ReorderLanding {
  let edge: VerticalEdge
  let drop: () -> Void
}

extension View {
  func liftable(_ id: String, name: String, lift: @escaping (RowLift) -> Void) -> some View {
    modifier(Liftable(id: id, name: name, lift: lift))
  }

  // oxlint-disable-next-line visor/comments -- what each closure argument means
  /// A row the owner can hold and drag onto another, or that takes such drops only when it doesn't `lift`.
  /// `landing` gets the held row's id and whether it is over this row's lower half.
  func reorderable(
    _ id: String, name: String, dragging: Binding<String?>, lifts: Bool = true,
    landing: @escaping (_ held: String, _ below: Bool) -> ReorderLanding?
  ) -> some View {
    modifier(Reorderable(id: id, name: name, dragging: dragging, lifts: lifts, landing: landing))
  }
}

private struct Reorderable: ViewModifier {
  let id: String
  let name: String
  @Binding var dragging: String?
  let lifts: Bool
  let landing: (String, Bool) -> ReorderLanding?
  @State private var height: CGFloat = 0
  @State private var edge: VerticalEdge?

  func body(content: Content) -> some View {
    lifted(content)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height
      } action: {
        height = $0
      }
      .overlay(alignment: edge == .bottom ? .bottom : .top) {
        if edge != nil {
          Capsule().fill(Palette.accent).frame(height: 3).padding(.horizontal, 12).allowsHitTesting(false)
            .accessibilityHidden(true)
        }
      }
      .dropDestination(for: ReorderDrag.self) { items, dropping in
        edge = nil

        guard let held = items.first?.id else { return }

        landing(held, dropping.location.y > height / 2)?.drop()
      }
      .onDropSessionUpdated { dropping in
        switch dropping.phase {
        case .entering, .active:
          let now = dragging.flatMap { landing($0, dropping.location.y > height / 2) }?.edge

          if now != edge {
            edge = now

            if now != nil { SlotHaptic.play() }
          }
        default: edge = nil
        }
      }
  }

  @ViewBuilder
  private func lifted(_ content: Content) -> some View {
    if lifts {
      content.liftable(id, name: name) { lift in
        let held = lift == .held ? id : nil

        if dragging != held { dragging = held }
      }
    } else {
      content
    }
  }
}

private struct Liftable: ViewModifier {
  let id: String
  let name: String
  let lift: (RowLift) -> Void

  func body(content: Content) -> some View {
    content
      .draggable(ReorderDrag(id: id)) {
        Text(name)
          .font(.subheadline.weight(.semibold))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .padding(.horizontal, 12)
          .padding(.vertical, 8)
          .background(Palette.panelLight, in: .capsule)
          .overlay { Capsule().strokeBorder(Palette.accent, lineWidth: 1.5) }
          .contentShape(.dragPreview, .capsule)
      }
      .onDragSessionUpdated { session in
        switch session.phase {
        case .initial, .active: lift(.held)
        case .ended(.cancel), .ended(.forbidden): lift(.cancelled)
        default: lift(.dropped)
        }
      }
  }
}
