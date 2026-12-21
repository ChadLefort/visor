import SwiftUI
import VisorKit

extension PaneLook {
  static var shade: Color { Palette.bg.mix(with: .black, by: 0.5) }
}

struct PaneZones: View {
  var body: some View {
    let store = PaneStore.shared

    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin
      let room = PaneArea.room(in: store.area.size)

      PaneZoneRoom()
        .frame(width: room.width, height: room.height)
        .offset(x: store.area.minX - origin.x, y: store.area.minY - origin.y)
    }
  }
}

private struct PaneZoneRoom: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let drag = PaneDrag.shared

    ZStack(alignment: .topLeading) {
      if let item = drag.item {
        GeometryReader { proxy in
          ZStack(alignment: .topLeading) {
            if let dimmed = drag.drop?.dimmed {
              PaneLook.shape.fill(PaneLook.shade.opacity(0.35)).placed(in: dimmed)
            }

            if let drop = drag.drop {
              PaneLook.shape.fill(Palette.accent.opacity(0.13))
                .overlay {
                  PaneLook.shape.strokeBorder(Palette.accent, style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
                }
                .overlay { PaneDropPill(text: sentence(drop, item), symbol: Self.symbol(drop.target)) }
                .placed(in: drop.lit)
            }

            ForEach(PaneSide.allCases, id: \.self) { side in
              Capsule().fill(Palette.accent.opacity(drag.drop?.target == .along(side) ? 1 : 0.33))
                .placed(in: Self.band(side, in: proxy.size))
            }
          }
          .animation(DeskMotion.enter, value: drag.drop)
        }
        .allowsHitTesting(false)
        .transition(.opacity)
        .accessibilityHidden(true)
      }

      if let lifted = drag.lifted {
        Color.clear
          .contentShape(.rect)
          .dropDestination(for: ReorderDrag.self) { _, dropping in
            drag.hover(lifted, at: dropping.location)
            drag.release()
          }
          .onDropSessionUpdated { dropping in
            switch dropping.phase {
            case .entering, .active: drag.hover(lifted, at: dropping.location)
            default: drag.leave()
            }
          }
      }
    }
    .animation(DeskMotion.fade, value: drag.item != nil)
  }

  private static func band(_ side: PaneSide, in room: CGSize) -> CGRect {
    switch side {
    case .left: CGRect(x: -2, y: room.height * 0.2, width: 6, height: room.height * 0.6)
    case .right: CGRect(x: room.width - 4, y: room.height * 0.2, width: 6, height: room.height * 0.6)
    case .up: CGRect(x: room.width * 0.3, y: -2, width: room.width * 0.4, height: 6)
    case .down: CGRect(x: room.width * 0.3, y: room.height - 4, width: room.width * 0.4, height: 6)
    }
  }

  private static func symbol(_ target: PaneDropTarget) -> String {
    switch target {
    case .onto: "rectangle"
    case .beside(_, let side), .along(let side): side.axis == .row ? "rectangle.split.2x1" : "rectangle.split.1x2"
    }
  }

  private func sentence(_ drop: PaneDrop, _ item: PaneDragItem) -> String {
    switch drop.target {
    case .onto(let pane) where item.pane != nil:
      let name = PaneStore.shared.models[pane].map { app.face(of: $0).title } ?? "this pane"

      return "Drop to swap \(item.title) with \(name)"
    case .onto:
      return (drop.full ? "\(PaneLimits.shared.panes) panes is the most. " : "") + "Drop to show \(item.title) here"
    case .beside(let pane, let side):
      let beside = [PaneSide.left: "left of", .right: "right of", .up: "above", .down: "below"][side] ?? ""
      let name = PaneStore.shared.models[pane].map { app.face(of: $0).title } ?? "this pane"

      return "Drop to put \(item.title) \(beside) \(name)"
    case .along(let side):
      let edge = [PaneSide.left: "left", .right: "right", .up: "top", .down: "bottom"][side] ?? ""

      return "Drop to put \(item.title) along the \(edge)"
    }
  }
}

private struct PaneDropPill: View {
  let text: String
  let symbol: String

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: symbol).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.accent)

      Text(text).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.text)
    }
    .lineLimit(1)
    .truncationMode(.middle)
    .padding(.vertical, 8)
    .padding(.horizontal, 14)
    .background(PaneLook.shade.opacity(0.85), in: Capsule())
    .overlay { Capsule().strokeBorder(Palette.accent.opacity(0.53)) }
    .padding(.horizontal, 12)
  }
}

extension View {
  fileprivate func placed(in frame: CGRect) -> some View {
    self.frame(width: frame.width, height: frame.height).offset(x: frame.minX, y: frame.minY)
  }
}

extension View {
  func paneDragSource(_ place: Place, leaving reorder: Reorder) -> some View {
    modifier(PaneDragSource(place: place, reorder: reorder))
  }

  func paneDragMark(_ place: Place) -> some View {
    overlay {
      if PaneDrag.shared.item?.place == place {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)

        shape.fill(Palette.accent.opacity(0.2))
          .overlay { shape.strokeBorder(Palette.accent, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3])) }
          // oxlint-disable-next-line visor/comments -- the rail tile's button style sets its own icon colour
          // The tile's button style colours its icon, so the lifted place's icon is drawn again here in the accent.
          .overlay {
            Group {
              if let mark = place.mark {
                mark.image.renderingMode(.template).resizable().scaledToFit().frame(width: 18, height: 18)
              } else {
                Image(systemName: place.symbol).font(.system(size: 17))
              }
            }
            .foregroundStyle(Palette.accent)
          }
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
  }
}

private struct PaneDragSource: ViewModifier {
  private static let handoff = 12.0

  let place: Place
  let reorder: Reorder
  @State private var frame = CGRect.zero
  @GestureState private var dragging = false

  func body(content: Content) -> some View {
    let drag = PaneDrag.shared
    let held = drag.item?.place == place

    content
      .onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: {
        frame = $0
      }
      .simultaneousGesture(
        DragGesture(minimumDistance: 6, coordinateSpace: .global)
          .updating($dragging) { _, state, _ in state = true }
          .onChanged { value in
            guard held || value.location.x > frame.midX + PlaceRail.width / 2 + Self.handoff else { return }

            reorder.release()
            drag.track(PaneDragItem(place: place), at: value.location)
          }
      )
      .onChange(of: dragging) {
        if !dragging { drag.release() }
      }
  }
}
