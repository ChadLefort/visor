import Observation
import SwiftUI
import VisorKit

nonisolated struct RexOrderDrag: Transferable, Hashable {
  let id: String

  static var transferRepresentation: some TransferRepresentation {
    ProxyRepresentation(exporting: { "reorder \($0.id)" }, importing: parse)
  }

  private static func parse(_ text: String) throws -> RexOrderDrag {
    let parts = text.split(separator: " ").map(String.init)

    guard parts.count == 2, parts[0] == "reorder", parts[1].hasPrefix("session:") || parts[1].hasPrefix("window:")
    else { throw CocoaError(.coderReadCorrupt) }

    return RexOrderDrag(id: parts[1])
  }
}

@Observable
final class RexReorder {
  var dragging: String?
  private var moved: [String: [String]] = [:]
  @ObservationIgnored private var sending: [String: Task<Void, Never>] = [:]

  func sorted<Item: Identifiable>(_ items: [Item], in list: String) -> [Item] where Item.ID == String {
    moved[list].map { RexOrder.sorted(items, by: $0, id: \.id) } ?? items
  }

  // oxlint-disable-next-line visor/comments
  // Shown at once, until the Rex action and the list read after it end; a refused move reads Rex's own order back.
  // Rex places each move relative to the order before it, so a list's moves reach Rex one at a time.
  func move(_ id: String, to order: [String], in list: String, send: @escaping (String?) -> Task<Void, Never>) {
    moved[list] = order

    let before = RexOrder.before(id, in: order)
    let previous = sending[list]

    sending[list] = Task {
      await previous?.value
      await send(before).value

      if moved[list] == order { moved[list] = nil }
    }
  }
}

extension AppModel {
  func moveRexSession(_ id: String, to order: [String], in list: String, on target: RexTarget? = nil) {
    rexReorder.move(id, to: order, in: list) { before in
      self.rexAct("Couldn't move the session", session: id, .moveSession(before: before), on: target)
    }
  }

  func moveRexTab(_ id: String, to order: [String], in session: String, on target: RexTarget? = nil) {
    rexReorder.move(id, to: order, in: session) { before in
      self.rexAct("Couldn't move the tab", session: session, .moveWindow(id, before: before), on: target)
    }
  }
}

struct RexReorderPlace {
  let id: String
  let name: String
  let order: [String]
  let move: (String, [String]) -> Void

  static func session(
    _ session: RexSessions.Session, among sessions: [RexSessions.Session], in list: String, app: AppModel,
    on target: RexTarget? = nil
  ) -> RexReorderPlace {
    RexReorderPlace(id: session.id, name: session.name, order: sessions.map(\.id)) {
      app.moveRexSession($0, to: $1, in: list, on: target)
    }
  }

  static func tab(
    _ window: RexSessions.Window, number: Int, in session: RexSessions.Session, among windows: [RexSessions.Window],
    app: AppModel, on target: RexTarget? = nil
  ) -> RexReorderPlace {
    RexReorderPlace(id: window.id, name: window.name(number), order: windows.map(\.id)) {
      app.moveRexTab($0, to: $1, in: session.id, on: target)
    }
  }
}

struct RexReorderItems: View {
  let place: RexReorderPlace

  var body: some View {
    ForEach([("Move up", "arrow.up", -1), ("Move down", "arrow.down", 1)], id: \.2) { label, symbol, by in
      if let order = RexOrder.step(place.order, place.id, by: by, among: place.order) {
        Button(label, systemImage: symbol) { place.move(place.id, order) }
      }
    }
  }
}

extension View {
  func rexReorderable(_ place: RexReorderPlace, lifts: Bool = true) -> some View {
    modifier(RexReorderable(place: place, lifts: lifts))
  }
}

private struct RexReorderable: ViewModifier {
  @Environment(AppModel.self) private var app
  let place: RexReorderPlace
  let lifts: Bool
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
      .dropDestination(for: RexOrderDrag.self) { items, dropping in
        edge = nil

        guard let id = items.first?.id, let order = landing(id, at: dropping.location.y) else { return }

        place.move(id, order)
      }
      .onDropSessionUpdated { dropping in
        switch dropping.phase {
        case .entering, .active:
          let below = dropping.location.y > height / 2
          let now = app.rexReorder.dragging.flatMap { landing($0, at: dropping.location.y) }.map { _ in
            below ? VerticalEdge.bottom : .top
          }

          if now != edge { edge = now }
        default: edge = nil
        }
      }
  }

  @ViewBuilder
  private func lifted(_ content: Content) -> some View {
    if lifts {
      content
        .draggable(RexOrderDrag(id: place.id)) {
          Text(place.name)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(Palette.panelLight, in: .capsule)
            .overlay { Capsule().strokeBorder(Palette.accent, lineWidth: 1.5) }
            .contentShape(.dragPreview, .capsule)
        }
        .onDragSessionUpdated { dragging in
          switch dragging.phase {
          case .initial, .active: if app.rexReorder.dragging != place.id { app.rexReorder.dragging = place.id }
          default: app.rexReorder.dragging = nil
          }
        }
    } else {
      content
    }
  }

  private func landing(_ id: String, at y: CGFloat) -> [String]? {
    RexOrder.place(place.order, id, beside: place.id, after: y > height / 2)
  }
}
